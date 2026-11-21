// Administracao: aprovacao de usuarios, planos, rede publica e estado do job horario
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, serverTimestamp } from '../firebase.js';
import { db } from '../fb.js';
import { S, ao } from '../dados.js';
import { $, $$, esc, ic, n, quando, toast, acao, dialogo } from '../ui.js';
import { PLANOS } from '../ciencia.js';
import { altitude } from '../meteo.js';
import { rota } from '../nav.js';

// Estacoes automaticas do INMET em Mato Grosso que estavam operando em nov/2026 (reserva se o catalogo nao responder)
const INMET_MT = [
  ['A901', 'Cuiabá', -15.6069, -56.0608, 184], ['A917', 'Sinop', -11.9822, -55.5661, 367], ['A904', 'Sorriso', -12.555, -55.7228, 379],
  ['A955', 'Lucas do Rio Verde', -13.075, -55.9114, 393], ['A912', 'Campo Verde', -15.5589, -55.1794, 747], ['A923', 'Primavera do Leste', -15.58, -54.3811, 680],
  ['A907', 'Rondonópolis', -16.4625, -54.5803, 290], ['A902', 'Tangará da Serra', -14.65, -57.4317, 440], ['A911', 'Sapezal', -13.3039, -58.7633, 105],
  ['A916', 'Querência', -12.6031, -52.1625, 355], ['A909', 'Alto Araguaia', -17.3394, -53.2244, 753], ['A934', 'Alto Taquari', -17.8411, -53.2894, 862],
  ['A964', 'Aripuanã', -10.1825, -59.4597, 230], ['A967', 'Barra do Bugres', -15.0758, -57.1947, 186], ['A945', 'Barra do Garças', -15.8847, -52.2272, 304],
  ['A927', 'Brasnorte (Novo Mundo)', -12.5219, -58.2314, 426], ['A905', 'Campo Novo do Parecis', -13.7858, -57.8386, 525], ['A962', 'Campos de Júlio', -13.7272, -59.2625, 620],
  ['A957', 'Canarana', -13.4706, -52.3044, 430], ['A958', 'Chapada dos Guimarães', -15.4606, -55.7497, 800], ['A954', 'Cocalinho', -14.3856, -51.0097, 252],
  ['A965', 'Colniza', -9.4522, -59.2353, 140], ['A963', 'Comodoro Norte', -13.6356, -59.785, 624], ['A968', 'Confresa', -10.6542, -51.5522, 240],
  ['A949', 'Diamantino', -14.3778, -56.3797, 317], ['A970', 'Espigão do Leste', -11.4267, -52.1858, 380], ['A951', 'Feliz Natal', -12.3969, -54.93, 373],
  ['A930', 'Gaúcha do Norte', -13.1847, -53.2575, 376], ['A932', 'Guiratinga', -16.3417, -53.7661, 525], ['A950', 'Itanhangá', -12.2342, -56.6022, 350],
  ['A933', 'Itiquira', -17.175, -54.5017, 593], ['A946', 'Marcelândia', -11.085, -54.5139, 291], ['A961', "Mirassol d'Oeste", -15.6403, -58.0789, 263],
  ['A953', 'Nova Canaã do Norte', -10.6244, -55.7242, 270], ['A928', 'Nova Maringá', -13.0386, -57.0922, 334], ['A929', 'Nova Ubiratã', -13.6867, -54.9561, 466],
  ['A956', 'Nova Xavantina', -14.6978, -52.3503, 306], ['A947', 'Novo Santo Antônio', -12.2881, -50.9714, 205], ['A966', 'Poconé', -17.3367, -56.77, 100],
  ['A937', 'Pontes e Lacerda', -15.3253, -59.2336, 273], ['A960', 'Porto Esperidião', -15.8608, -58.4722, 159], ['A935', 'Porto Estrela', -15.3247, -57.2258, 148],
  ['A944', 'Rosário Oeste', -14.8289, -56.4419, 195], ['A903', 'São José do Rio Claro', -13.4539, -56.6772, 340], ['A936', 'Salto do Céu', -15.1247, -58.1272, 301],
  ['A948', 'Santa Rita do Trivelato', -13.8181, -55.2678, 510], ['A931', 'Santo Antônio do Leste', -14.925, -53.8844, 662], ['A969', 'Santo Antônio do Leverger', -15.8547, -56.0708, 190],
  ['A952', 'Tabaporã', -11.0506, -56.8358, 337]];

/** Lista atual do INMET (estacoes automaticas de MT em operacao). Se o catalogo falhar, usa a lista acima. */
async function catalogoInmet() {
  try {
    const r = await fetch('https://apitempo.inmet.gov.br/estacoes/T', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const todas = await r.json();
    const titulo = (t) => t.toLowerCase().replace(/(^|[\s(.'])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Do|Da|Dos|Das|De|E)\b/g, (m) => m.toLowerCase());
    const mt = todas.filter((e) => e.SG_ESTADO === 'MT');
    return {
      fonte: 'catalogo do INMET',
      operando: mt.filter((e) => e.CD_SITUACAO === 'Operante' && !e.DT_FIM_OPERACAO).map((e) => [e.CD_ESTACAO, titulo(e.DC_NOME), +e.VL_LATITUDE, +e.VL_LONGITUDE, Math.round(+e.VL_ALTITUDE)]),
      pane: mt.filter((e) => e.CD_SITUACAO !== 'Operante' || e.DT_FIM_OPERACAO).map((e) => e.CD_ESTACAO),
    };
  } catch (x) {
    console.warn('catalogo INMET indisponivel, usando lista interna', x);
    return { fonte: 'lista interna (nov/2026)', operando: INMET_MT, pane: [] };
  }
}

let el; let usuarios = [];
export async function abrir(secao) {
  if (!el) {
    el = secao;
    el.innerHTML = `
      <div class="cab"><div><h1>Administracao</h1><p>Cadastros, planos, rede publica e saude do sistema.</p></div></div>
      <div class="grade g3" id="ad-num"></div>
      <div class="card mt"><div class="cab" style="margin-bottom:8px"><h3>${ic('usuario')}Usuarios</h3>
        <select id="ad-filtro" style="width:auto"><option value="pending">Aguardando aprovacao</option><option value="active">Ativos</option><option value="suspended">Suspensos</option><option value="">Todos</option></select></div>
        <div class="rolagem"><table id="ad-us"></table></div></div>
      <div class="grade g2 mt">
        <div class="card"><h3>${ic('sinal')}Rede publica</h3><div id="ad-pub"></div>
          <div class="linha-acoes mt"><button class="btn prim peq" id="ad-nova">+ Estacao publica</button><button class="btn peq" id="ad-mt">Sincronizar com o INMET (MT)</button></div></div>
        <div class="card"><h3>${ic('relogio')}Atualizacao automatica</h3><div id="ad-status"></div></div>
      </div>`;
    $('#ad-filtro').addEventListener('change', tabela);
    $('#ad-nova').addEventListener('click', () => formPublica());
    $('#ad-mt').addEventListener('click', () => acao($('#ad-mt'), semearMT));
    ao('estacoes', () => rota.atual === '/admin' && publica());
  }
  await carregar();
}

async function carregar() {
  const [us, st] = await Promise.all([getDocs(collection(db, 'users')), getDoc(doc(db, 'sistema', 'status'))]);
  usuarios = us.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => ((b.criadoEm && b.criadoEm.toMillis()) || 0) - ((a.criadoEm && a.criadoEm.toMillis()) || 0));
  const pend = usuarios.filter((u) => u.status === 'pending').length;
  if (!pend && $('#ad-filtro').value === 'pending') $('#ad-filtro').value = 'active';
  $('#ad-num').innerHTML = [['Usuarios', usuarios.length, `${pend} aguardando aprovacao`], ['Estacoes', S.todas.length, `${S.todas.filter((e) => e.public).length} publicas · ${S.todas.filter((e) => e.type === 'sensor').length} sensores`], ['Propriedades', S.props.length, `${n(S.props.reduce((s, p) => s + (p.areaHa || 0), 0), 0)} ha mapeados`]]
    .map(([r, v, s]) => `<div class="card"><div class="suave">${r}</div><div class="grande-num num">${v}</div><div class="suave peq">${s}</div></div>`).join('');
  tabela(); publica();
  const s = st.exists() ? st.data() : null;
  $('#ad-status').innerHTML = s ? `
    <p>Ultima execucao <b>${quando(s.em)}</b> (${s.horaLocal ? s.horaLocal.replace('T', ' ') + 'h' : ''}) · ${s.estacoes} estacoes em ${n(s.duracaoS, 0)} s.</p>
    ${s.em && Date.now() - s.em.toMillis() > 2.5 * 3600e3 ? '<div class="aviso alto mt"><div><b>O job horario esta atrasado</b>Confira a aba Actions do repositorio no GitHub (workflow "Dados").</div></div>' : ''}
    ${(s.falhas || []).map((f) => `<div class="aviso alto mt"><div>${esc(f)}</div></div>`).join('')}
    ${(s.sensoresParados || []).map((x) => `<div class="aviso mt"><div><b>${esc(x.nome)}</b>sensor sem dados ${quando(x.ultimo)}</div></div>`).join('')}
    ${!(s.falhas || []).length && !(s.sensoresParados || []).length ? '<div class="aviso ok mt"><div><b>Tudo funcionando</b>Sem falhas na ultima atualizacao.</div></div>' : ''}`
    : '<div class="aviso info"><div><b>O job ainda nao rodou</b>Depois de configurar o GitHub, rode o workflow "Dados" em Actions (ou espere a proxima hora).</div></div>';
}

function tabela() {
  const f = $('#ad-filtro').value;
  const l = usuarios.filter((u) => !f || u.status === f);
  const selo = { pending: 'ambar', active: 'verde', suspended: 'vermelho' };
  const nomeSit = { pending: 'aguardando', active: 'ativo', suspended: 'suspenso' };
  $('#ad-us').innerHTML = l.length ? `<tr><th>Nome</th><th>E-mail</th><th>Situacao</th><th>Plano</th><th>Desde</th><th></th></tr>` + l.map((u) => `
    <tr><td><b>${esc(u.name)}</b>${u.role === 'admin' ? ' <span class="selo vermelho">admin</span>' : ''}</td><td>${esc(u.email)}</td>
    <td><span class="selo ${selo[u.status] || ''}">${nomeSit[u.status] || esc(u.status)}</span></td>
    <td><select data-plano="${esc(u.uid)}" style="width:auto">${Object.entries(PLANOS).map(([k, p]) => `<option value="${k}"${u.plan === k ? ' selected' : ''}>${p.nome}</option>`).join('')}</select></td>
    <td class="suave">${u.criadoEm ? u.criadoEm.toDate().toLocaleDateString('pt-BR') : ''}</td>
    <td><div class="linha-acoes" style="justify-content:flex-end">
      ${u.status !== 'active' ? `<button class="btn prim peq" data-st="active" data-uid="${esc(u.uid)}">Aprovar</button>` : ''}
      ${u.status !== 'suspended' && u.uid !== S.user.uid ? `<button class="btn peq perigo" data-st="suspended" data-uid="${esc(u.uid)}">Suspender</button>` : ''}
      ${u.uid !== S.user.uid ? `<button class="btn peq" data-role="${u.role === 'admin' ? 'client' : 'admin'}" data-uid="${esc(u.uid)}">${u.role === 'admin' ? 'Tirar admin' : 'Tornar admin'}</button>` : ''}
    </div></td></tr>`).join('') : '<tr><td class="vazio">Ninguem nesta situacao.</td></tr>';
  const salvar = (b, uid, dados) => acao(b, async () => { await updateDoc(doc(db, 'users', uid), { ...dados, atualizadoEm: serverTimestamp() }); toast('Usuario atualizado.'); await carregar(); });
  $$('#ad-us [data-st]').forEach((b) => b.addEventListener('click', () => salvar(b, b.dataset.uid, { status: b.dataset.st })));
  $$('#ad-us [data-role]').forEach((b) => b.addEventListener('click', () => { if (confirm('Alterar o papel deste usuario?')) salvar(b, b.dataset.uid, { role: b.dataset.role }); }));
  $$('#ad-us [data-plano]').forEach((s) => s.addEventListener('change', () => salvar(null, s.dataset.plano, { plan: s.value })));
}

function publica() {
  const pub = S.todas.filter((e) => e.public).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  $('#ad-pub').innerHTML = pub.length ? `<table>${pub.map((e) => `<tr><td><b>${esc(e.name)}</b> ${e.inmetCode ? `<span class="selo ambar">${esc(e.inmetCode)}</span>` : ''}${e.active === false ? ' <span class="selo">desligada</span>' : ''}</td>
    <td class="suave">${quando(e.ultimoDado)}</td><td><button class="btn peq" data-ed="${esc(e.id)}">Editar</button></td></tr>`).join('')}</table>` : '<p class="suave">Nenhuma estacao publica. Use o botao abaixo para comecar com as 10 estacoes INMET de Mato Grosso.</p>';
  $$('#ad-pub [data-ed]').forEach((b) => b.addEventListener('click', () => formPublica(S.todas.find((e) => e.id === b.dataset.ed))));
}

async function semearMT() {
  const { fonte, operando, pane } = await catalogoInmet();
  const existentes = new Set(S.todas.map((e) => e.id));
  let novas = 0;
  for (const [cod, nome, lat, lon, alt] of operando) {
    const id = `pub_${cod.toLowerCase()}`;
    if (existentes.has(id)) continue;
    await setDoc(doc(db, 'stations', id), { owner: null, name: nome, type: 'publica', public: true, active: true, lat, lon, elevation: alt, propertyId: null, inmetCode: cod, deviceUid: null, deviceEmail: null, criadoEm: serverTimestamp() });
    novas++;
  }
  // estacoes que o INMET marcou como em pane ou desativadas: desliga aqui tambem (os dados viriam so do modelo)
  const emPane = S.todas.filter((e) => e.public && e.active !== false && e.inmetCode && pane.includes(e.inmetCode));
  toast(`${fonte}: ${operando.length} estacoes operando em MT, ${novas} nova(s) cadastrada(s).${emPane.length ? ` ${emPane.length} da rede estao em pane no INMET.` : ''} Os dados chegam na proxima atualizacao horaria.`);
}

function formPublica(e = null) {
  dialogo(`<div class="dlg-cab"><h2>${e ? 'Editar' : 'Nova'} estacao publica</h2><button class="btn fantasma peq" data-fechar>${ic('x')}</button></div>
    <form id="pp" class="pilha"><div class="form">
      <label>Nome<input id="pp-nome" required maxlength="100" value="${esc(e && e.name)}"></label>
      <label>Codigo INMET (opcional)<input id="pp-cod" maxlength="8" value="${esc(e && e.inmetCode)}" placeholder="A901" ${e ? 'disabled' : ''}></label>
      <label>Latitude<input id="pp-lat" type="number" step="any" required value="${e ? e.lat : ''}"></label>
      <label>Longitude<input id="pp-lon" type="number" step="any" required value="${e ? e.lon : ''}"></label>
      <label>Altitude (m)<input id="pp-alt" type="number" value="${e ? e.elevation ?? '' : ''}" placeholder="automatica"></label>
      ${e ? `<label class="linha"><input type="checkbox" id="pp-ativa"${e.active !== false ? ' checked' : ''}> Ativa</label><label class="linha"><input type="checkbox" id="pp-pub"${e.public ? ' checked' : ''}> Aparece no portal</label>` : ''}
    </div><div class="linha-acoes"><button class="btn prim" id="pp-ok">Salvar</button><button type="button" class="btn" data-fechar>Cancelar</button></div></form>`, (d) => {
    $('#pp', d).addEventListener('submit', (ev) => {
      ev.preventDefault();
      acao($('#pp-ok', d), async () => {
        const lat = +$('#pp-lat', d).value; const lon = +$('#pp-lon', d).value;
        const alt = $('#pp-alt', d).value === '' ? ((await altitude(lat, lon)) ?? 0) : +$('#pp-alt', d).value;
        const base = { name: $('#pp-nome', d).value.trim(), lat, lon, elevation: alt };
        if (e) await updateDoc(doc(db, 'stations', e.id), { ...base, active: $('#pp-ativa', d).checked, public: $('#pp-pub', d).checked });
        else {
          const cod = $('#pp-cod', d).value.trim().toUpperCase() || null;
          const id = `pub_${(cod || base.name).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`;
          await setDoc(doc(db, 'stations', id), { ...base, owner: null, type: 'publica', public: true, active: true, propertyId: null, inmetCode: cod, deviceUid: null, deviceEmail: null, criadoEm: serverTimestamp() });
        }
        d.close(); toast('Estacao salva.');
      });
    });
  });
}
