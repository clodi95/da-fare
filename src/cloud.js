// I servizi da cui arrivano i file in rete, con una faccia sola: seafile.js e nextcloud.js. Ogni libreria sa a quale servizio appartiene dal suo id.
import * as F from './seafile.js';
import * as N from './nextcloud.js';

export { SeaError, typeOf, nativeVideo, streamError } from './seafile.js';
export const SERVICES = { seafile: F, nextcloud: N };
export const NAMES = { seafile: 'Seafile', nextcloud: 'Nextcloud' };
export const serviceOf = (repo) => (N.isMine(repo) ? 'nextcloud' : 'seafile');
export const nameOf = (repo) => NAMES[serviceOf(repo)];
const of = (repo) => SERVICES[serviceOf(repo)];
export const linked = () => Object.keys(SERVICES).filter((s) => SERVICES[s].account());
// repo: l'accesso che serve per quella libreria. Senza: un accesso qualsiasi.
export const account = (repo) => (repo ? of(repo).account() : F.account() ?? N.account());
// Dopo un'eliminazione si può tornare indietro?
export const hasTrash = (repo) => !N.isMine(repo) || !!N.account()?.trash;

// Le librerie di tutti i servizi collegati. Se uno non risponde restano gli altri, e failed dice chi manca: [{ service, error }].
export async function libraries() {
  const on = linked(), all = await Promise.allSettled(on.map((s) => SERVICES[s].libraries())), failed = [];
  if (!on.length) throw new F.SeaError('login');
  all.forEach((r, i) => { if (r.status === 'rejected') failed.push({ service: on[i], error: r.reason }); });
  if (failed.length === on.length) throw Object.assign(failed[0].error, { service: failed[0].service });
  return Object.assign(all.flatMap((r) => r.value ?? []), { failed });
}
const by = (fn) => (repo, ...rest) => of(repo)[fn](repo, ...rest);
export const [about, tree, folder, under, unlock, rename, mkdir, renameDir, moveDir, rmdir, create, update, remove, restore, withLink, anew, download, icon96, streams, pull] =
  ['about', 'tree', 'folder', 'under', 'unlock', 'rename', 'mkdir', 'renameDir', 'moveDir', 'rmdir', 'create', 'update', 'remove', 'restore', 'withLink', 'anew', 'download', 'icon96', 'streams', 'pull'].map(by);
export const source = (lib, path, x) => of(lib.id).source(lib, path, x);
export const needsApk = (repo) => of(repo).needsApk();
export const maxSize = (lib, max) => (lib.id ? of(lib.id) : F).maxSize(lib, max);
// Tra due servizi il file passa dal telefono, tutto in memoria: per questo c'è un limite.
export const ACROSS = 50 * 2 ** 20;
export async function transfer(repo, path, toRepo, dir, move, size) {
  if (of(repo) === of(toRepo)) return of(repo).transfer(repo, path, toRepo, dir, move);
  if (size > ACROSS) throw new F.SeaError('across');
  const name = await create(toRepo, dir, path.slice(path.lastIndexOf('/') + 1), await download(repo, path, size));
  if (move) await remove(repo, path);
  return name;
}
// Dal telefono. file: { path (assoluto), name, time }, send(url): come lo manda a Seafile la parte nativa.
export const fromPhone = (repo, dir, file, send) => (N.isMine(repo) ? N.fromPhone(repo, dir, file.name, file.path, file.time) : F.upload(repo, dir, send));
