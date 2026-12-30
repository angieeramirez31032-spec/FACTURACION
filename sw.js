// Entrega las fotos guardadas en este navegador (/_blob/<id>). El resto de los pedidos sigue su camino normal.
const leer = (id) => new Promise((ok, no) => {
  const r = indexedDB.open('escaner');
  // Si la base no existe, no hay que crearla vacía desde acá.
  r.onupgradeneeded = () => r.transaction.abort();
  r.onerror = () => no(r.error);
  r.onsuccess = () => {
    const db = r.result, q = db.transaction('blobs').objectStore('blobs').get(id);
    q.onsuccess = () => { db.close(); ok(q.result?.blob); };
    q.onerror = () => { db.close(); no(q.error); };
  };
});
oninstall = () => skipWaiting();
onactivate = (e) => e.waitUntil(clients.claim());
onfetch = (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || !u.pathname.startsWith('/_blob/')) return;
  e.respondWith(leer(u.pathname.slice(7)).catch(() => null).then((b) => (b ? new Response(b, { headers: { 'Cache-Control': 'no-store' } }) : new Response('', { status: 404 }))));
};
