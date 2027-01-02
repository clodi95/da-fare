// La coda delle operazioni sui file: una alla volta, in ordine. Qui solo i conti, senza interfaccia.
// add({ title, run, retry }): run(tick, job) fa il lavoro e risponde { text, bad: quanti non riusciti, undo } (tutto facoltativo).
// await tick(fatti, totale, testo) prima di ogni pezzo dice a che punto si è; se risponde false ci si ferma.
// between(): quello che si può infilare tra un pezzo e l'altro.
export function makeQueue({ changed = () => {}, between = async () => {} } = {}) {
  const jobs = [];
  let now = null, ids = 0;
  const waiting = () => jobs.filter((j) => j.state === 'wait');
  async function next() {
    if (now) return;
    const job = waiting()[0];
    if (!job) return;
    now = job;
    job.state = 'run';
    changed();
    let r, error = null;
    try {
      r = await job.run(async (done, total, text = '') => {
        Object.assign(job, { done, total, text });
        changed();
        await between();
        return !job.stop;
      }, job);
    } catch (e) { error = e; }
    now = null;
    Object.assign(job, { state: error || r?.bad ? 'bad' : job.stop ? 'stopped' : 'done', end: r?.text ?? '', undo: r?.undo, retry: r?.retry, error, run: null });
    if (job.state === 'done') job.done = job.total;
    job.finish(job);
    const old = jobs.filter((j) => !['wait', 'run'].includes(j.state));
    for (const j of old.slice(0, -30)) jobs.splice(jobs.indexOf(j), 1);
    changed();
    next();
  }
  return {
    get jobs() { return jobs; },
    get now() { return now; },
    get busy() { return !!now || waiting().length > 0; },
    // Una voce rimasta da prima: serve solo a dirlo.
    note(job) { jobs.push({ id: ++ids, done: 0, total: 0, text: '', ...job }); changed(); },
    add({ title, run }) {
      let finish;
      const over = new Promise((r) => { finish = r; }), job = { id: ++ids, title, run, state: 'wait', done: 0, total: 0, text: '', stop: false, over, finish };
      jobs.push(job);
      changed();
      queueMicrotask(next);
      return job;
    },
    // Chi è in corso finisce il pezzo che sta facendo.
    stop(job) {
      if (job.state === 'wait') { jobs.splice(jobs.indexOf(job), 1); job.state = 'stopped'; job.finish(job); } else job.stop = true;
      changed();
    },
    clear() { for (const j of [...jobs]) if (j.state !== 'wait' && j.state !== 'run') jobs.splice(jobs.indexOf(j), 1); changed(); },
  };
}
// Quanto è fatto di tutta l'operazione, da 0 a 1; null se è un pezzo solo e non si sa.
export const share = (j) => (j.total > 1 ? Math.min(1, j.done / j.total) : null);
