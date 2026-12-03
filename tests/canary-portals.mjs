import assert from 'node:assert/strict';
import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/javascript,*/*' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} al consultar ${url}`);
  }
  return res.text();
}

function assertMarkers(label, body, markers) {
  const missing = markers.filter((m) => !body.includes(m));
  assert.equal(missing.length, 0, `[CANARY ${label}] Faltan marcadores clave: ${missing.join(', ')}`);
}

async function checkComputrabajo() {
  const html = await fetchText('https://pe.computrabajo.com/empleos-en-lima');
  assertMarkers('Computrabajo HTML', html, [
    'box_offer',
    'js-o-link',
    'data-offers-grid-detail-container',
    'data-offers-grid-apply-container',
    'pag_numeric'
  ]);

  const applyBundleMatch = html.match(/src="(\/\/[^"]*offerssplitgrid\.apply\.bundle\.min\.js[^"]*)"/i);
  assert.ok(applyBundleMatch, '[CANARY Computrabajo] No se encontró bundle offerssplitgrid.apply');
  const applyJs = await fetchText(`https:${applyBundleMatch[1]}`);
  assertMarkers('Computrabajo apply.js', applyJs, ['data-apply-ac', 'form-apply-kq', 'div-kq']);
  console.log('✓ Canary Computrabajo OK');
}

async function checkBumeran() {
  const html = await fetchText('https://www.bumeran.com.pe/empleos.html');
  const mainMatch = html.match(/src="(\/candidate\/static\/js\/main\.[^"]+\.js)"/);
  assert.ok(mainMatch, '[CANARY Bumeran] No se encontró bundle main.*.js');

  const mainJs = await fetchText(`https://www.bumeran.com.pe${mainMatch[1]}`);
  assertMarkers('Bumeran main.js', mainJs, [
    'token_auth_postulante',
    'form-preguntas',
    'Postularme',
    'sueldoPretendido'
  ]);

  const hashMapMatch = mainJs.match(/\+"\."\+(\{[^}]+\})\[e\]\+"\.chunk\.js"/);
  assert.ok(hashMapMatch, '[CANARY Bumeran] No se encontró mapa de hashes webpack');
  const fichaHashMatch = hashMapMatch[1].match(/974:"([a-f0-9]+)"/);
  const listadoHashMatch = hashMapMatch[1].match(/579:"([a-f0-9]+)"/);
  assert.ok(fichaHashMatch && listadoHashMatch, '[CANARY Bumeran] No se pudieron resolver chunks fichaAviso/listadoAvisos');

  const [fichaJs, listadoJs] = await Promise.all([
    fetchText(`https://www.bumeran.com.pe/candidate/static/js/fichaAviso.${fichaHashMatch[1]}.chunk.js`),
    fetchText(`https://www.bumeran.com.pe/candidate/static/js/listadoAvisos.${listadoHashMatch[1]}.chunk.js`)
  ]);

  assertMarkers('Bumeran fichaAviso', fichaJs, ['ficha-detalle', 'section-postular-bar', 'descripcion-aviso']);
  assertMarkers('Bumeran listadoAvisos', listadoJs, ['listado-avisos']);
  console.log('✓ Canary Bumeran OK');
}

await checkComputrabajo();
await checkBumeran();
