import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [action = 'list', id, cardId] = process.argv.slice(2);
const db = new DatabaseSync(resolve(process.env.DATA_DIR || './data', 'stories.sqlite'), {
  readOnly: action === 'list'
});
if (action === 'list') {
  console.table(db.prepare("SELECT id, created_at, stage, attempts FROM stories WHERE stage <> 'done' ORDER BY created_at").all());
} else if (action === 'retry' && id) {
  const result = db.prepare(`UPDATE stories SET
      stage = CASE WHEN article IS NULL THEN 'generate' ELSE 'deliver' END,
      attempts = 0, next_at = 0
    WHERE id = ? AND stage IN ('review', 'failed_generate', 'failed_deliver')`).run(id);
  console.log('Возвращено в очередь:', result.changes);
} else if (action === 'confirm' && id && cardId) {
  const result = db.prepare("UPDATE stories SET stage = 'done', card_id = ? WHERE id = ? AND stage = 'review'")
    .run(cardId, id);
  console.log('Отмечено доставленными:', result.changes);
} else {
  console.error('Команды: list, retry <номер заявки>, confirm <номер заявки> <ID карточки>');
  process.exitCode = 1;
}
db.close();
