import { questions } from './questions.mjs';

const form = document.querySelector('#story');
const status = document.querySelector('#status');
const button = form.querySelector('button');
const source = new URLSearchParams(location.search).get('utm_source');
let id;

for (const [index, question] of questions.entries()) {
  const label = document.createElement('label');
  label.textContent = question.label;
  if (!question.required) {
    const optional = document.createElement('span');
    optional.className = 'optional';
    optional.textContent = ' · по желанию';
    label.append(optional);
  }
  const field = document.createElement(question.line ? 'input' : 'textarea');
  field.name = 'answer' + index;
  field.required = Boolean(question.required);
  field.maxLength = question.max;
  if (question.hint) {
    const hint = document.createElement('span');
    hint.className = 'question-hint';
    hint.id = 'hint-' + index;
    hint.textContent = question.hint;
    field.setAttribute('aria-describedby', hint.id);
    label.append(hint);
  }
  label.append(field);
  document.querySelector('#questions').append(label);
}
form.hidden = false;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = 'Отправляем историю…';
  try {
    id ??= crypto.randomUUID();
    const fields = new FormData(form);
    const response = await fetch('./api/story', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id, source,
        firstName: fields.get('firstName'),
        lastName: fields.get('lastName'),
        answers: questions.map((_, index) => fields.get('answer' + index))
      })
    });
    const result = await response.json();
    if (!response.ok) {
      status.textContent = result.error || 'Отправьте историю ещё раз.';
      return;
    }
    form.hidden = true;
    document.querySelector('#form-title').textContent = 'История принята';
    status.textContent = 'Спасибо, что пригласили нас в гости! Номер заявки: ' + result.id;
    status.focus();
  } catch {
    status.textContent = 'Не удалось подтвердить отправку. Попробуйте снова. Ответы сохранены в форме.';
  } finally {
    button.disabled = false;
  }
});
