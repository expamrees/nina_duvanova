import json
import os
import sys
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, LongTable, PageBreak, Paragraph, SimpleDocTemplate, Spacer


def number(value):
    return f'{value // 100:,}'.replace(',', ' ') + f',{value % 100:02}'


def date(value):
    return '.'.join(reversed(value.split('-')))


def contract_pdf(doc, body, title):
    author = doc['contractType'] == 'author'
    role = 'Автор' if author else 'Исполнитель'
    heading = 'ДОГОВОР АВТОРСКОГО ЗАКАЗА' if author else 'ДОГОВОР ВОЗМЕЗДНОГО ОКАЗАНИЯ УСЛУГ'
    customer = doc['customer'].replace('ИП ', 'Индивидуальный предприниматель ', 1)
    performer = doc['performerCaption']
    if doc['contractType'] != 'ip':
        performer = doc['status'] + ' Российской Федерации ' + performer
    def cell(text):
        return Paragraph(escape(text).replace('\n', '<br/>'), body)
    def parties(left, right):
        return LongTable([[cell('Заказчик'), cell(role)], [cell(left), cell(right)]],
                         colWidths=[245, 245], splitInRow=1, style=[
                             ('GRID', (0, 0), (-1, -1), .4, colors.grey),
                             ('VALIGN', (0, 0), (-1, -1), 'TOP')])
    year, month, day = doc['contractDate'].split('-')
    months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split()
    place_date = LongTable([[cell('г. Санкт-Петербург'), Paragraph(
        f'{day} {months[int(month)-1]} {year} г.', ParagraphStyle('Date', parent=body, alignment=2))]],
        colWidths=[245, 245])
    story = [Paragraph(heading, title), place_date,
             parties(customer, performer), Spacer(1, 12)]
    counters = [0, 0, 0]
    section = ParagraphStyle('Section', parent=body, fontSize=11, spaceBefore=8, keepWithNext=True)
    for level, text in doc['clauses']:
        if level >= 0:
            counters[level] += 1
            for index in range(level + 1, len(counters)):
                counters[index] = 0
            prefix = '.'.join(map(str, counters[:level + 1])) + '. '
        else:
            prefix = '— ' if level == -1 else ''
        story.append(Paragraph(escape(prefix + text), section if level in (0, -2) else body))
    story.append(parties(customer + '\n' + doc['org'], performer + '\n' + doc['details']))
    story.append(KeepTogether([Spacer(1, 14), cell('Заказчик __________ ' + doc['customer']),
                               cell(role + ' __________ ' + doc['performerSignature'])]))
    SimpleDocTemplate(sys.stdout.buffer, leftMargin=48, rightMargin=48, topMargin=44,
                      bottomMargin=44, title=heading).build(story)


def renewal_pdf(document, body, title):
    customer = document.get('customer') or 'ИП Песочников Илья Витальевич'
    role = 'Автор' if document.get('contractType') == 'author' else 'Исполнитель'
    ref = {'mixed': 'Разделом 7', 'author': 'разделом «Соглашение об электронном взаимодействии»'}.get(document.get('contractType'), 'Разделом 5')
    performer = document['performerCaption']
    contractor = document['performerSignature'] or performer
    def row(*values):
        return [Paragraph(escape(value).replace('\n', '<br/>'), body) for value in values]

    contract = 'авторского заказа' if document.get('contractType') == 'author' else 'возмездного оказания услуг'
    story = [Paragraph('СОГЛАШЕНИЕ', title), Paragraph(escape(
        f"к Договору {contract} от {date(document['contractDate'])} г. (далее Договор)"),
        ParagraphStyle('Subtitle', parent=body, alignment=1)), Spacer(1, 15),
        LongTable([row('г. Санкт-Петербург', f"Дата пролонгации — {date(document['renewalDate'])} г.")],
                  colWidths=[262, 225]),
        Spacer(1, 13), LongTable([
            row('Заказчик', role),
            row(customer.replace('ИП ', 'Индивидуальный предприниматель\n', 1), performer),
        ], colWidths=[243, 244], style=[('VALIGN', (0, 0), (-1, -1), 'TOP'),
                                       ('GRID', (0, 0), (-1, -1), .5, colors.grey)]), Spacer(1, 17)]
    terms = [f"Стороны пришли к соглашению о пролонгации срока действия Договора до {date(document['newEnd'])}.",
             'Настоящее соглашение вступает в силу с момента его подписания Сторонами.',
             f'Соглашение подписывается способом, предусмотренным {ref} Договора.']
    story.extend(Paragraph(escape(f'{index}. {term}'), body) for index, term in enumerate(terms, 1))
    story += [Spacer(1, 20), LongTable([row('ЗАКАЗЧИК:\n' + customer, f'{role.upper()}:\n{contractor}'),
                                      row('___________________________', '___________________________')],
                                     colWidths=[243, 244], style=[('VALIGN', (0, 0), (-1, -1), 'TOP')])]
    SimpleDocTemplate(sys.stdout.buffer, leftMargin=48, rightMargin=48, topMargin=50,
                      title='Соглашение о пролонгации договора').build(story)


def expert_act(doc):
    from io import BytesIO
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen.canvas import Canvas

    def long_date(iso):
        y, m, day = iso.split('-')
        months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split()
        return f'«{day}» {months[int(m)-1]} {y} г.'

    def txt(value, size=11, align=0):
        style = ParagraphStyle('Act', fontName='Contract', fontSize=size, leading=size*1.22,
                               alignment=align, spaceAfter=4, splitLongWords=True)
        return Paragraph(escape(str(value)), style)

    def grid(rows, widths, style=(), repeat=0):
        return LongTable(rows, colWidths=widths, repeatRows=repeat, style=[
            ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 4),
            ('RIGHTPADDING', (0, 0), (-1, -1), 4), *style])

    contract = doc['contract']
    when = long_date(doc['actDate'])
    name = doc['requisites']['fullName']
    pages = [txt('Приложение № 1', 12), txt('к договору № '+contract['number'], 12),
             txt('от '+long_date(contract['date']), 12), Spacer(1, 7),
             txt('Акт оказанных услуг № '+str(doc['number']), 17, 1),
             grid([[txt('г. Санкт-Петербург'), txt(when, 11, 2)]], [290, 224]),
             grid([[txt('Заказчик:'), txt(doc['contract']['customer'].replace('ИП ', 'Индивидуальный предприниматель ', 1))],
                   [txt('Исполнитель:'), txt(name)]], [100, 414]),
             txt('Составили настоящий Акт о нижеследующем.'),
             txt('1. Исполнитель оказал предусмотренные Договором услуги в указанном ниже объеме.')]
    rows = [[txt('№', 10), txt('Дата, тема и фактическая продолжительность Мероприятия; созданные Материалы и записи, наименования файлов или ссылки', 10), txt('Стоимость, руб.', 10)]]
    for i, row in enumerate(doc['services'], 1):
        info = [date(row['appearance']), row.get('format'), row['title'],
                (str(row['duration'])+' мин') if row.get('duration') else '',
                row.get('recording'), *row.get('materials', '').splitlines()]
        rows.append([txt(i, 10), txt(' · '.join(filter(None, info)), 10), txt(number(row['amount']), 10, 2)])
    while len(rows) < 4:
        rows.append([txt(len(rows), 10), '', ''])
    pages.extend([grid(rows, [30, 365, 90], [('GRID', (0, 0), (-1, -1), .5, colors.black)], 1), Spacer(1, 8)])
    pages.append(KeepTogether([
        txt('2. Общая стоимость принятых услуг составляет '+number(doc['total'])+' руб.'),
        txt('3. НДС, включенный в стоимость, либо основание освобождения от НДС — НДС не облагается.'),
        txt('4. Услуги и переданные Исполнителем Материалы и записи приняты Заказчиком. Акт подтверждает передачу Результатов и состоявшийся переход к Заказчику исключительных авторских и смежных прав в предусмотренном Договором объеме.'),
        txt('5. Замечания Заказчика и согласованные сроки устранения недостатков ______________________________.'), Spacer(1, 7),
        grid([[txt('Заказчик:'), '', txt('Исполнитель:')],
              [txt(doc['contract']['customer']), '', txt(name)],
              [Spacer(1, 26), '', ''], [txt(when), '', txt(when)]], [243, 28, 243],
             [('LINEABOVE', (0, 3), (0, 3), .5, colors.black),
              ('LINEABOVE', (2, 3), (2, 3), .5, colors.black)])]))

    class ActCanvas(Canvas):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self.states = []

        def showPage(self):
            self.states.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            for state in self.states:
                self.__dict__.update(state)
                self.setFont('Contract', 9)
                self.drawRightString(555, 812, 'Конфиденциально')
                self.drawRightString(555, 24, f'С. {self._pageNumber} из {len(self.states)}')
                if doc.get('testRun'):
                    self.drawString(40, 24, 'ДЕМО · НЕ ДЛЯ ПОДПИСАНИЯ')
                super().showPage()
            super().save()

    buf = BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, topMargin=43, bottomMargin=43, leftMargin=34, rightMargin=34,
                      title=doc.get('fileName', 'Акт оказанных услуг')).build(pages, canvasmaker=ActCanvas)
    sys.stdout.buffer.write(buf.getvalue())


def main():
    document = json.load(sys.stdin.buffer)
    basename = 'times.ttf' if os.name == 'nt' else 'DejaVuSerif.ttf'
    folder = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' if os.name == 'nt' else Path('/usr/share/fonts/truetype/dejavu')
    pdfmetrics.registerFont(TTFont('Contract', os.environ.get('SMZ_PDF_FONT') or str(folder / basename)))
    body = ParagraphStyle('Body', fontName='Contract', fontSize=10, leading=15, spaceAfter=9)
    title = ParagraphStyle('Title', parent=body, fontSize=15, leading=20, alignment=1)
    if document.get('kind') == 'contract':
        return contract_pdf(document, body, title)
    if document.get('kind') == 'expertAct':
        return expert_act(document)
    if document.get('kind') == 'renewal':
        renewal_pdf(document, body, title)
        return
    cell = ParagraphStyle('Cell', parent=body, fontSize=9, leading=13, spaceAfter=0, splitLongWords=True)
    count_cell = ParagraphStyle('CountCell', parent=cell, alignment=1)
    cost_cell = ParagraphStyle('CostCell', parent=cell, alignment=2)
    pages = []

    def add(value, style=body):
        pages.append(Paragraph(escape(value), style))

    contract_date = date(document['contract']['date'])
    start, end = date(document['start']), date(document['end'])
    order_date = date(document.get('orderDate', document['start']))
    act_date = date(document.get('actDate', document['end']))
    customer, performer = document['contract']['customer'], document['requisites']['fullName']
    performer_signature = document['performerSignature'] or performer
    order = f"Заказ Заказчика №{document['number']} от {order_date} г."
    flat = document.get('flatServices')
    shared = document.get('sharedPeriod')
    author_order = document['contract'].get('type') == 'author'
    dated_entries = document.get('datedEntries', False)
    def amount(value):
        return f"{value // 100:,}".replace(',', ' ') if flat and value % 100 == 0 else number(value)

    act_terms = [
        f'1. Исполнитель оказал в период с {start} г. по {end} г. следующие услуги:',
        '2. Вышеперечисленные услуги оказаны полностью и в срок. Заказчик претензий к объему, качеству и срокам оказания услуг Исполнителя не имеет.',
        f"3. Общая стоимость оказанных услуг Исполнителя составляет {amount(document['total'])} рублей. НДС не предусмотрен.",
        '4. Акт подписан Сторонами в порядке, предусмотренном разделом 5 Договора.',
    ]
    mixed = document['contract'].get('type') == 'mixed'
    if not author_order:
        order_terms = [
            f'1. В период с {start} г. по {end} г. Исполнитель оказывает следующие услуги:',
            '2. Общая сумма вознаграждения Исполнителя рассчитывается исходя из стоимости единицы услуги (согласно таблице выше), а также фактического количества оказанных услуг. Итоговая сумма фиксируется в Акте приёма‑передачи оказанных услуг (далее — Акт).',
            '3. Заказчик обязуется оплатить вознаграждение Исполнителю в течение 5 (пяти) календарных дней с даты подписания Акта при отсутствии замечаний.',
        ]
        if mixed:
            order_terms[2] = '3. ' + 'Вознаграждение Исполнителя оплачивается Заказчиком в течение 7 (семи) рабочих дней со дня подписания Сторонами Акта без замечаний.'
            act_terms[3] = act_terms[3].replace('разделом 5', 'разделом 7')
    if author_order:
        order_terms = [
            '1. Перечень создаваемых произведений Исполнителем:',
            f'2. Автор создает и передает Произведение и исключительные права на него по настоящему Заказу в период с {start} г. по {end} г.',
            '3. Общая сумма вознаграждения Исполнителя определяется исходя из стоимости и количества созданных и переданных Произведений (и исключительных прав на них) и фиксируется в Акте приема-передачи оказанных услуг и Произведения (далее Акт). НДС не предусмотрен.',
            '4. Вознаграждение Автора оплачивается Заказчиком в течение 7 (семи) рабочих дней со дня подписания Сторонами Акта без замечаний.',
            '5. Способ передачи произведения устанавливается Сторонами дополнительно.',
        ]
        act_terms = [
            f'1. Автор в период с {start} г. по {end} г. создал следующие Произведения и передал Заказчику исключительное право на Произведения:',
            '2. Автор подтверждает передачу Заказчику исключительного права на все созданные Произведения во исполнение Заказа Заказчика в полном объеме на весь срок защиты исключительного права, предусмотренного ст. 1281 ГК РФ. Финансовых (не предусмотренных Договором, Заказом и Актом) и иных претензий в отношении созданных Произведений Автор не имеет.',
            f"3. Общая стоимость созданных Произведений (исключительных прав на них) Автора составляет {amount(document['total'])} рублей. НДС не предусмотрен в связи с тем, что Автор состоит на учете в налоговой инспекции в качестве плательщика налога на профессиональный доход.",
            '4. Автор не позднее следующего рабочего дня за днем получения вознаграждения обязуется зафиксировать вознаграждение в приложении «Мой налог» и направить чек об оплате Заказчику.',
            '5. Акт подписан Сторонами в порядке, предусмотренном разделом Договора “Соглашение об электронном взаимодействии”.',
        ]
        if document['contract'].get('generatedType') == 'author':
            order_terms[3] = '4. Вознаграждение выплачивается Заказчиком Автору в безналичной форме по реквизитам Автора, указанным в Договоре в течение 5 (пяти) дней с момента подписания Акта приема-передачи.'

    def table(rows, widths, act=False):
        styles = [cell, cell, count_cell, cost_cell] if act else [cell] * len(widths)
        pages.append(LongTable([[Paragraph(escape(value).replace('\n', '<br/>'), style)
                                 for value, style in zip(row, styles)] for row in rows],
                               colWidths=widths, repeatRows=1, splitInRow=1, style=[
                                   ('GRID', (0, 0), (-1, -1), .4, colors.grey),
                                   ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#eeeeee')),
                                   ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                               ]))
        pages.append(Spacer(1, 8))

    service_entries, work_entries = [], []
    if flat:
        for service in document['services']:
            period = f"{date(service['start'])} — {date(service['end'])}"
            components = service.get('components') or [service]
            for component in components:
                entries = work_entries if component.get('kind') == 'work' else service_entries
                entry_title = component['title']
                if component.get('careDetails'):
                    entry_title += '\n' + '\n'.join('• ' + item for item in component['careDetails'])
                if dated_entries:
                    entry_title += '\nДата: ' + date(service['start'])
                entries.append({**component, 'title': entry_title, 'period': period})
                for material in component.get('careMaterials', []):
                    work_entries.append({'title': material, 'period': period, 'amount': 0, 'includedInBundle': True,
                                         'billing': {'label': '1 произведение', 'quantity': '1'}})

    act_columns = ['Цена за единицу, руб.', 'Количество', 'Стоимость, руб.']
    act_widths = [220, 125, 65, 85]

    def flat_table(entries, title_label, period_label, act):
        show_period = not act and not (shared or author_order)
        headings = [title_label] + ([period_label] if show_period else [])
        widths = [355, 140] if not show_period else [245, 140, 110]
        if act:
            headings += act_columns
            widths = act_widths
        else:
            headings.append('Расценка, руб.')
        rows = []
        for entry in entries:
            row = [entry['title']] + ([entry['period']] if show_period else [])
            billing = entry['billing']
            label = billing['label']
            rate = (f"{amount(billing['price'])} руб. за {label}" if not entry.get('includedInBundle')
                    else f'{label} в составе общей суммы')
            total = 'В составе общей суммы' if entry.get('includedInBundle') else amount(entry['amount'])
            if act:
                row += [rate, str(billing['quantity']), total]
            else:
                row.append(rate)
            rows.append(row)
        table([headings] + (rows or [['—'] * len(headings)]), widths, act)

    if mixed and work_entries:
        period_text = f'Исполнитель создает и передает Произведение и исключительные права на него и оказывает услуги по настоящему Заказу в период с {start} г. по {end} г.'
        if not service_entries:
            period_text = period_text.replace(' и оказывает услуги', '')
        fee = 'Общая сумма вознаграждения Исполнителя определяется исходя из стоимости и количества созданных и переданных Произведений (и исключительных прав на них) и оказанных услуг  и фиксируется в Акте приема-передачи оказанных услуг и Произведения (далее Акт). НДС не предусмотрен.'
        rights = 'Исполнитель подтверждает передачу Заказчику исключительного права на все созданные Произведения во исполнение Заказа Заказчика в полном объеме на весь срок защиты исключительного права, предусмотренного ст. 1281 ГК РФ. Финансовых (не предусмотренных Договором, Заказом и Актом) и иных претензий в отношении созданных Произведений и оказанных услуг Исполнитель не имеет.'
        total_text = f"Общая стоимость созданных Произведений (исключительных прав на них) и оказанных услуг Исполнителя составляет {amount(document['total'])} рублей. НДС не предусмотрен в связи с тем, что Исполнитель состоит на учете в налоговой инспекции в качестве плательщика налога на профессиональный доход."
        if not service_entries:
            fee = fee.replace(' и оказанных услуг', '').replace('оказанных услуг и ', '')
            rights = rights.replace(' и оказанных услуг', '')
            total_text = total_text.replace(' и оказанных услуг', '')
        first = 3 if service_entries else 2
        order_terms = ['1. ' + 'Перечень создаваемых произведений Исполнителем:', f'{first}. {period_text}', f'{first+1}. {fee}',
                       f'{first+2}. ' + 'Вознаграждение Исполнителя оплачивается Заказчиком в течение 7 (семи) рабочих дней со дня подписания Сторонами Акта без замечаний.', f'{first+3}. ' + 'Способ передачи произведения устанавливается Сторонами дополнительно.']
        act_terms = ['1. ' + f'Исполнитель в период с {start} г. по {end} г. создал следующие Произведения и передал Заказчику исключительное право на Произведения:', '2. ' + rights, '3. ' + total_text, '4. ' + 'Исполнитель не позднее следующего рабочего дня за днем получения вознаграждения обязуется зафиксировать вознаграждение в приложении «Мой налог» и направить чек об оплате Заказчику.']

    for act in (False, True):
        if act:
            pages.append(PageBreak())
        services_only = not work_entries
        act_name = 'оказанных услуг' if services_only else 'оказанных услуг и Произведения'
        act_title = (f"АКТ ПРИЕМА-ПЕРЕДАЧИ ОКАЗАННЫХ УСЛУГ №{document['number']} от {act_date} г." if services_only
                     else f"АКТ приема-передачи №{document['number']} {act_name} от {act_date} г.")
        if author_order or (work_entries and not service_entries):
            act_title = f"АКТ приема-передачи Произведения №{document['number']} от {act_date} г."
        add(act_title if act else order, title)
        if act:
            add(f'к Заказу №{document["number"]} от {order_date} г.')
        if not act or not author_order or dated_entries:
            contract_label = 'авторского заказа' if author_order else 'возмездного оказания услуг'
            contract_number = document['contract'].get('number', '')
            number_label = f' №{contract_number}' if contract_number and contract_number != contract_date else ''
            add(f'к Договору {contract_label}{number_label} от {contract_date} г.')
        add(f'Заказчик: {customer}')
        performer_label = 'Автор' if author_order else 'Исполнитель'
        add(f'{performer_label}: {performer}')
        terms = act_terms if act else order_terms
        add(terms[0])
        if mixed and work_entries:
            flat_table(work_entries, 'Наименование Произведения', 'Период создания', act)
            if not act:
                add('Дополнительные характеристики согласовываются Сторонами в онлайн-сервисе.')
            if service_entries:
                add('и оказал следующие услуги:' if act else '2. ' + 'Перечень услуг, оказываемых Исполнителем:')
                flat_table(service_entries, 'Наименование услуги', 'Период оказания услуги', act)
        elif flat:
            if service_entries:
                flat_table(service_entries, 'Наименование услуги', 'Период оказания услуги', act)
            if work_entries:
                flat_table(work_entries, 'Наименование Произведения', 'Период создания', act)
        else:
            headings = ['Наименование услуги', 'Единица', 'Цена за ед., ₽']
            widths = [325, 65, 105]
            if act:
                headings = ['Наименование услуги'] + act_columns
                widths = act_widths
            rows = [headings]
            for service in document['services']:
                billing = service['billing']
                if act:
                    row = [service['title'], f"{number(billing['price'])} руб. за {billing['label']}",
                           str(billing['quantity']), number(service['amount'])]
                else:
                    row = [service['title'], billing['label'], f"{number(billing['price'])} руб. за {billing['label']}"]
                rows.append(row)
            table(rows,widths,act)
        for term in terms[1:]:
            add(term)
        pages.append(KeepTogether([
            Paragraph(escape(f'Заказчик ____________________  {customer}'), body),
            Spacer(1, 8),
            Paragraph(escape(f'{performer_label} ____________________  {performer_signature}'), body),
        ]))
    def mark_test_page(canvas, page):
        if document.get('testRun'):
            canvas.saveState()
            canvas.setFont('Contract', 9)
            canvas.setFillColor(colors.HexColor('#8b3d00'))
            canvas.drawCentredString(page.pagesize[0] / 2, page.pagesize[1] - 32,
                                     'ТЕСТОВЫЙ ДОКУМЕНТ')
            canvas.restoreState()

    SimpleDocTemplate(sys.stdout.buffer, pagesize=(595.28, 841.89), leftMargin=44,
                      rightMargin=44, topMargin=50, bottomMargin=50, title=document.get('fileName', order).removesuffix('.pdf')).build(
                          pages, onFirstPage=mark_test_page, onLaterPages=mark_test_page)


if __name__ == '__main__':
    main()
