// Send a popup message to every app (shown once per phone).
//   npm run announce -- --title "v1.3 is out" --body "New insights and offline mode." \
//        --link "https://github.com/njagan04/expense_tracker/releases/latest" --label "Download" --below 1.3.0
//   npm run announce -- --off        (take the current message down)
//   npm run announce                 (show what is live)
import { parseArgs } from 'node:util';
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL!);
const { values: a } = parseArgs({
  options: {
    title: { type: 'string' }, body: { type: 'string' }, link: { type: 'string' },
    label: { type: 'string' }, below: { type: 'string' }, off: { type: 'boolean' },
  },
});

if (a.off) {
  await sql`update announcements set active = false where active`;
  console.log('No message is showing now.');
} else if (a.title || a.body) {
  if (!a.title || !a.body) throw new Error('Give both --title and --body');
  if (a.link && !/^https:\/\//.test(a.link)) throw new Error('--link must start with https://');
  if (a.below && !/^\d+\.\d+\.\d+$/.test(a.below)) throw new Error('--below must look like 1.3.0');
  await sql`update announcements set active = false where active`;
  const [r] = await sql`
    insert into announcements (title, body, link, link_label, below_version)
    values (${a.title}, ${a.body}, ${a.link ?? null}, ${a.label ?? (a.link ? 'Open' : null)}, ${a.below ?? null})
    returning id`;
  console.log(`Message #${r.id} is live. Each phone shows it once, the next time the app opens.`);
} else {
  const [r] = await sql`select * from announcements where active order by id desc limit 1`;
  console.log(r ?? 'No message is showing.');
}
