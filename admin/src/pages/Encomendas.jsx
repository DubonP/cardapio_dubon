import { useState, useEffect, useCallback, useRef } from 'react'
import api from '../lib/api'
import Modal from '../components/Modal'

// Encomendas: pedidos marcados para outro dia (Natal, Ano Novo, festas...).
// Segue o padrão da página de Pedidos (entregas): mesmas marcações e cores,
// cancelamento com confirmação (encomenda nunca é apagada) e impressão em 58mm.

const fmt = (v) => 'R$ ' + Number(v ?? 0).toFixed(2).replace('.', ',')
const PAG = { DINHEIRO: '💵 Dinheiro', MAQUINA: '💳 Cartão/QR', PIX: '📱 Pix' }
const PAG_TXT = { DINHEIRO: 'Dinheiro', MAQUINA: 'Cartão/QR', PIX: 'Pix' }
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const DIAS_CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

function diaSemana(dataStr) {
  const [y, m, d] = dataStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

// "2026-12-24" -> "24/12"
function fmtDia(dataStr) {
  const [, m, d] = dataStr.split('-')
  return `${d}/${m}`
}

// "2026-12-24" -> "Quinta, 24/12/2026"
function fmtDataLonga(dataStr) {
  const [y, m, d] = dataStr.split('-')
  return `${DIAS[diaSemana(dataStr)]}, ${d}/${m}/${y}`
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

const isKiloItem = (item) => item.produto?.categoria?.tipo === 'KILO'

// Quantidade legível: gramas para KILO, unidades para o resto
function fmtQtd(quantidade, kilo) {
  if (!kilo) return `${quantidade}×`
  return quantidade >= 1000 ? `${String(quantidade / 1000).replace('.', ',')}kg` : `${quantidade}g`
}

// Item do formulário: do cardápio ({ produtoId }) ou avulso, fora do catálogo ({ avulso, nome, preco })
const itemParaApi = (i) => (i.avulso
  ? { nomeAvulso: i.nome, precoAvulso: i.preco, quantidade: i.quantidade }
  : { produtoId: i.produtoId, quantidade: i.quantidade })
const chaveItem = (i) => (i.avulso ? `a:${i.nome}:${i.preco}:${i.quantidade}` : `${i.produtoId}:${i.quantidade}`)

function nomeItem(item) {
  const cat = item.produto?.categoria?.nome
  if (item.nomeAvulso) return item.nomeAvulso
  const nome = item.produto?.nome ?? '(produto removido)'
  return !isKiloItem(item) && cat ? `${cat} - ${nome}` : nome
}

// ─── Status e cores (mesma lógica da página de Pedidos) ────────────────────────
// cancelado > finalizado > saiu > impresso > avisado > pago > sem marcação
function statusEncomenda(e) {
  if (e.cancelado) return 'cancelado'
  if (e.finalizado) return 'finalizado'
  if (e.saiuEntrega) return 'saiu'
  if (e.impresso) return 'impresso'
  if (e.avisado) return 'avisado'
  if (e.pago) return 'pago'
  return 'none'
}

const STATUS_COR = {
  cancelado:  { card: 'bg-gray-200 border-gray-400',     wm: 'CANCELADO',  wmColor: '#374151', side: 'bg-gray-100 border-gray-400 text-gray-600' },
  finalizado: { card: 'bg-red-200 border-red-600',       wm: 'FINALIZADO', wmColor: '#b91c1c', side: 'bg-red-50 border-red-500 text-red-700' },
  saiu:       { card: 'bg-green-200 border-green-600',   wm: 'SAIU',       wmColor: '#15803d', side: 'bg-green-50 border-green-500 text-green-700' },
  impresso:   { card: 'bg-blue-200 border-blue-600',     wm: 'IMPRESSO',   wmColor: '#1d4ed8', side: 'bg-blue-50 border-blue-500 text-blue-700' },
  avisado:    { card: 'bg-purple-200 border-purple-600', wm: 'AVISADO',    wmColor: '#7e22ce', side: 'bg-purple-50 border-purple-500 text-purple-700' },
  pago:       { card: 'bg-amber-200 border-amber-600',   wm: 'PAGO',       wmColor: '#b45309', side: 'bg-amber-50 border-amber-500 text-amber-700' },
  none:       { card: 'bg-white border-gray-200',        wm: null,         side: 'bg-white border-gray-200 text-gray-600' },
}

const FILTROS_STATUS = [
  { key: '',           label: 'Todos os status' },
  { key: 'aberto',     label: 'Em aberto' },
  { key: 'none',       label: 'Sem marcação' },
  { key: 'pago',       label: 'Pago' },
  { key: 'avisado',    label: 'Avisado' },
  { key: 'impresso',   label: 'Impresso' },
  { key: 'saiu',       label: 'Saiu' },
  { key: 'finalizado', label: 'Finalizado' },
  { key: 'cancelado',  label: 'Cancelado' },
]

const FILTROS_SEPARADO = [
  { key: '',    label: 'Separados e não separados' },
  { key: 'sim', label: '📦 Só separados' },
  { key: 'nao', label: '⏳ Só não separados' },
]

function passaSeparado(e, filtro) {
  if (filtro === 'sim') return !!e.separado
  if (filtro === 'nao') return !e.separado
  return true
}

function passaFiltro(e, filtro) {
  if (!filtro) return true
  if (filtro === 'aberto') return !e.finalizado && !e.cancelado
  return statusEncomenda(e) === filtro
}

// Em aberto primeiro (por horário), depois finalizadas e canceladas
function ordenar(lista, porData) {
  const peso = (e) => (e.cancelado ? 2 : e.finalizado ? 1 : 0)
  return [...lista].sort((a, b) => {
    if (porData && a.dataEntrega !== b.dataEntrega) return a.dataEntrega.localeCompare(b.dataEntrega)
    if (peso(a) !== peso(b)) return peso(a) - peso(b)
    if (a.horaEntrega !== b.horaEntrega) return a.horaEntrega.localeCompare(b.horaEntrega)
    return a.numeroEncomenda - b.numeroEncomenda
  })
}

// ─── Impressão (58mm) — número bem grande no topo ──────────────────────────────
function gerarReciboHTML(e, tituloDia) {
  const itensHTML = e.itens
    .map((item) => `<div class="row"><span>${fmtQtd(item.quantidade, isKiloItem(item))} ${esc(nomeItem(item))}</span><span>${fmt(item.totalItem)}</span></div>`)
    .join('')

  const enderecoHTML =
    e.tipoEntrega === 'ENTREGA'
      ? `<div class="sec bold">ENTREGA:</div>
         <div class="bold">${esc(e.rua)}, ${esc(e.numero)}</div>
         <div class="bold">Bairro: ${esc(e.bairro)}</div>
         ${e.referencia ? `<div class="bold">Ref: ${esc(e.referencia)}</div>` : ''}`
      : `<div class="center bold">★ RETIRADA NA LOJA ★</div>`

  const parcial = Number(e.pagamentoParcial || 0)
  const parcialHTML = parcial > 0
    ? `<div class="div"></div>
       <div class="row"><span>Pago (sinal)</span><span>${fmt(parcial)}</span></div>
       <div class="row bold"><span>RESTANTE</span><span>${fmt(Math.max(0, Number(e.total) - parcial))}</span></div>`
    : ''

  const quando = `${fmtDia(e.dataEntrega)} (${DIAS_CURTO[diaSemana(e.dataEntrega)].toUpperCase()}) - ${e.horaEntrega}`

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Courier New',Courier,monospace;font-size:13px;font-weight:bold;width:48mm;padding:3mm 2mm 3mm 1mm;margin:0}
@page{size:58mm auto;margin:0}
.center{text-align:center}.bold{font-weight:bold}
.div{border-top:1px dashed #000;margin:4px 0}
.row{display:flex;justify-content:space-between;gap:4px}
.row span:first-child{flex:1}
.sec{margin-top:4px}
</style></head><body>
<div class="center bold" style="font-size:72px;line-height:1">#${e.numeroEncomenda}</div>
<div class="center bold" style="font-size:14px;margin-top:2px">ENCOMENDA</div>
${tituloDia ? `<div class="center bold" style="font-size:16px">${esc(tituloDia.toUpperCase())}</div>` : ''}
<div class="center bold" style="font-size:17px;margin-top:2px">${quando}</div>
<div class="div"></div>
<div class="center bold" style="font-size:14px">SORVETERIA DUBON</div>
<div class="center bold">Cliente: ${esc(e.clienteNome)}</div>
<div class="center">Tel: ${esc(e.whatsappCliente)}</div>
<div class="div"></div>
${itensHTML}
<div class="div"></div>
${Number(e.taxaEntrega) > 0 ? `<div class="row"><span>Taxa entrega</span><span>${fmt(e.taxaEntrega)}</span></div>` : ''}
${parcialHTML}
<div class="div"></div>
${enderecoHTML}
<div class="div"></div>
<div class="row bold" style="font-size:17px"><span>TOTAL</span><span>${fmt(e.total)}</span></div>
${e.pago
  ? `<div class="center bold" style="font-size:22px;margin-top:2px">✔ PAGO</div>`
  : `<div class="center bold" style="font-size:15px;margin-top:2px">${PAG_TXT[e.formaPagamento] || e.formaPagamento}</div>
     ${e.trocoPara ? `<div class="center" style="font-size:11px">Troco para: ${fmt(e.trocoPara)}</div>` : ''}`
}
</body></html>`
}

function imprimir(e, tituloDia) {
  const win = window.open('', '_blank', 'width=420,height=700,menubar=no,toolbar=no')
  if (!win) { alert('Permita popups para imprimir.'); return }
  win.document.write(gerarReciboHTML(e, tituloDia))
  win.document.close()
  win.focus()
  setTimeout(() => { win.print() }, 400)
}

function linkWhatsApp(numero) {
  let n = String(numero || '').replace(/\D/g, '')
  if (n.length <= 11) n = '55' + n
  return `https://wa.me/${n}`
}

// ─── Página ────────────────────────────────────────────────────────────────────
export default function Encomendas() {
  const [date, setDate] = useState(today())
  const [dia, setDia] = useState({ titulo: '', taxaPadrao: 0, encomendas: [] })
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('')
  const [separadoFilter, setSeparadoFilter] = useState('')
  const [busca, setBusca] = useState('')
  const [resultadosBusca, setResultadosBusca] = useState(null)
  const [atrasadas, setAtrasadas] = useState([])
  const [proximos, setProximos] = useState([])
  const [form, setForm] = useState(null) // { encomenda?: existente } quando o modal está aberto
  const [highlightId, setHighlightId] = useState(null)
  const buscaReq = useRef(0)

  const carregarDia = useCallback(async () => {
    try {
      const { data } = await api.get('/api/admin/encomendas', { params: { data: date } })
      setDia(data)
    } catch {
      // silencia erros de polling
    } finally {
      setLoading(false)
    }
  }, [date])

  const carregarExtras = useCallback(async () => {
    try {
      const [a, p] = await Promise.all([
        api.get('/api/admin/encomendas/atrasadas'),
        api.get('/api/admin/encomendas/proximos'),
      ])
      setAtrasadas(a.data)
      setProximos(p.data)
    } catch {}
  }, [])

  const buscar = useCallback(async (q) => {
    const req = ++buscaReq.current
    if (!q.trim()) { setResultadosBusca(null); return }
    try {
      const { data } = await api.get('/api/admin/encomendas/busca', { params: { q } })
      if (req === buscaReq.current) setResultadosBusca(data)
    } catch {}
  }, [])

  const recarregar = useCallback(() => {
    carregarDia()
    carregarExtras()
    if (busca.trim()) buscar(busca)
  }, [carregarDia, carregarExtras, buscar, busca])

  useEffect(() => {
    setLoading(true)
    carregarDia()
  }, [carregarDia])

  useEffect(() => { carregarExtras() }, [carregarExtras])

  // Atualiza a cada 30s (várias pessoas podem anotar encomendas ao mesmo tempo)
  useEffect(() => {
    const t = setInterval(recarregar, 30000)
    return () => clearInterval(t)
  }, [recarregar])

  useEffect(() => {
    const t = setTimeout(() => buscar(busca), 300)
    return () => clearTimeout(t)
  }, [busca, buscar])

  // Aplica uma encomenda atualizada em todas as listas da tela
  const aplicar = (atualizada) => {
    const troca = (lista) => lista.map((e) => (e.id === atualizada.id ? atualizada : e))
    setDia((d) => ({ ...d, encomendas: troca(d.encomendas) }))
    setResultadosBusca((r) => (r ? troca(r) : r))
  }

  const handleFlags = async (enc, mudancas) => {
    aplicar({ ...enc, ...mudancas })
    try {
      const { data } = await api.patch(`/api/admin/encomendas/${enc.id}/flags`, mudancas)
      aplicar(data)
      if ('finalizado' in mudancas || 'cancelado' in mudancas) carregarExtras()
    } catch (err) {
      aplicar(enc)
      alert(err.response?.data?.error || 'Erro ao atualizar encomenda')
    }
  }

  const irParaDia = (d, id) => {
    setBusca('')
    setResultadosBusca(null)
    setDate(d)
    if (id) {
      setHighlightId(id)
      setTimeout(() => {
        document.getElementById(`encomenda-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 600)
      setTimeout(() => setHighlightId((h) => (h === id ? null : h)), 2500)
    }
  }

  const scrollTo = (id) => {
    document.getElementById(`encomenda-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightId(id)
    setTimeout(() => setHighlightId((h) => (h === id ? null : h)), 1500)
  }

  const onSalvo = (salva) => {
    setForm(null)
    if (salva.dataEntrega !== date) irParaDia(salva.dataEntrega, salva.id)
    else { carregarDia(); setHighlightId(salva.id); setTimeout(() => setHighlightId(null), 2000) }
    carregarExtras()
    if (busca.trim()) buscar(busca)
  }

  const modoBusca = resultadosBusca !== null
  const base = modoBusca ? resultadosBusca : dia.encomendas
  const lista = ordenar(base.filter((e) => passaFiltro(e, statusFilter) && passaSeparado(e, separadoFilter)), modoBusca)
  const ativasDia = dia.encomendas.filter((e) => !e.cancelado)
  const sidebar = [...dia.encomendas].sort((a, b) => a.horaEntrega.localeCompare(b.horaEntrega) || a.numeroEncomenda - b.numeroEncomenda)

  return (
    <div className="lg:flex lg:items-start lg:gap-6">
      <div className="flex-1 min-w-0">
        {/* ── Cabeçalho ── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-xl font-bold text-brand">Encomendas</h1>
            <p className="text-sm text-gray-500 mt-0.5">Pedidos marcados para outros dias</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={recarregar} className="text-sm text-brand-light hover:underline">↻ Atualizar</button>
            <button
              onClick={() => setForm({})}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-brand text-white hover:bg-brand-light"
            >
              + Nova encomenda
            </button>
          </div>
        </div>

        {/* ── Aviso de encomendas atrasadas ── */}
        {atrasadas.length > 0 && (
          <div className="mb-4 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3">
            <p className="text-sm font-bold text-red-700">
              ⚠️ {atrasadas.length} encomenda{atrasadas.length !== 1 ? 's' : ''} de dias anteriores ainda em aberto
            </p>
            <p className="text-xs text-red-600 mb-2">
              Marque como finalizada ou cancelada. Enquanto houver encomenda em aberto, a numeração não volta para 1.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {atrasadas.map((a) => (
                <button
                  key={a.id}
                  onClick={() => irParaDia(a.dataEntrega, a.id)}
                  className="text-xs px-2 py-1 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100"
                >
                  <b>#{a.numeroEncomenda}</b> {a.clienteNome} · {fmtDia(a.dataEntrega)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Filtros ── */}
        <div className="flex flex-wrap gap-2 mb-3">
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && irParaDia(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
          />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar nome ou número…"
            className="flex-1 min-w-[12rem] border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
          >
            {FILTROS_STATUS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
          <select
            value={separadoFilter}
            onChange={(e) => setSeparadoFilter(e.target.value)}
            className={`border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand ${separadoFilter ? 'border-teal-500 bg-teal-50 text-teal-800 font-medium' : 'border-gray-300'}`}
          >
            {FILTROS_SEPARADO.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </div>

        {/* ── Próximos dias com encomendas ── */}
        {proximos.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mb-4">
            <span className="text-xs text-gray-400 mr-1">Próximos dias:</span>
            {proximos.map((p) => (
              <button
                key={p.data}
                onClick={() => irParaDia(p.data)}
                className={`text-xs px-2 py-1 rounded-lg border ${
                  p.data === date && !modoBusca
                    ? 'bg-brand text-white border-brand'
                    : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {fmtDia(p.data)} {DIAS_CURTO[diaSemana(p.data)]}
                {p.titulo && <b> · {p.titulo}</b>}
                {p.quantidade > 0 && <span className="opacity-70"> ({p.quantidade})</span>}
              </button>
            ))}
          </div>
        )}

        {/* ── Título do dia / resultado da busca ── */}
        {modoBusca ? (
          <div className="mb-4">
            <h2 className="text-lg font-bold text-gray-700">🔎 Resultados da busca ({lista.length})</h2>
            <p className="text-xs text-gray-400">Últimos 30 dias e próximos dias. Limpe a busca para voltar ao dia selecionado.</p>
          </div>
        ) : (
          <TituloDia
            date={date}
            titulo={dia.titulo}
            total={ativasDia.length}
            onSalvo={(titulo) => { setDia((d) => ({ ...d, titulo })); carregarExtras() }}
          />
        )}

        {/* ── Lista ── */}
        {loading && !modoBusca ? (
          <div className="text-center py-16 text-gray-400">Carregando…</div>
        ) : lista.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <div className="text-4xl mb-2">📭</div>
            <p>{modoBusca ? 'Nenhuma encomenda encontrada' : 'Nenhuma encomenda para este dia'}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {lista.map((e) => (
              <EncomendaCard
                key={e.id}
                enc={e}
                mostrarData={modoBusca}
                highlighted={e.id === highlightId}
                onFlags={(m) => handleFlags(e, m)}
                onEdit={() => setForm({ encomenda: e })}
                onPrint={() => {
                  imprimir(e, modoBusca ? '' : dia.titulo)
                  if (!e.impresso) handleFlags(e, { impresso: true })
                }}
                onIrParaDia={() => irParaDia(e.dataEntrega, e.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── Atalho lateral: encomendas do dia ── */}
      {!modoBusca && !loading && sidebar.length > 0 && (
        <aside className="mt-6 lg:mt-0 lg:w-60 lg:shrink-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto bg-white rounded-xl border border-gray-200 p-3">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 px-1">Encomendas do dia</h2>
          <ul className="space-y-1">
            {sidebar.map((e) => (
              <li key={e.id}>
                <button
                  onClick={() => scrollTo(e.id)}
                  className={`w-full text-left text-sm px-2 py-1.5 rounded-lg border-2 font-medium truncate hover:brightness-95 ${STATUS_COR[statusEncomenda(e)].side}`}
                >
                  {e.separado && <span title="Separado">📦 </span>}<span className="font-bold">{e.numeroEncomenda}</span> - {e.horaEntrega} - {e.clienteNome}
                </button>
              </li>
            ))}
          </ul>
        </aside>
      )}

      {form && (
        <EncomendaForm
          encomenda={form.encomenda}
          dataInicial={date >= today() ? date : today()}
          taxaPadrao={dia.taxaPadrao}
          onClose={() => setForm(null)}
          onSalvo={onSalvo}
        />
      )}
    </div>
  )
}

// ─── Título do dia (ex: "Natal") ───────────────────────────────────────────────
function TituloDia({ date, titulo, total, onSalvo }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState(titulo)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => { setTexto(titulo); setEditando(false) }, [titulo, date])

  const salvar = async () => {
    setSalvando(true)
    try {
      const { data } = await api.put(`/api/admin/encomendas/dias/${date}`, { titulo: texto })
      onSalvo(data.titulo)
      setEditando(false)
    } catch (err) {
      alert(err.response?.data?.error || 'Erro ao salvar título')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="mb-4">
      <p className="text-sm text-gray-500">
        {fmtDataLonga(date)} · {total} encomenda{total !== 1 ? 's' : ''}
        {date === today() && <span className="ml-1 text-emerald-600 font-semibold">(hoje)</span>}
      </p>
      {editando ? (
        <div className="flex gap-2 mt-1">
          <input
            autoFocus
            value={texto}
            maxLength={60}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') salvar(); if (e.key === 'Escape') setEditando(false) }}
            placeholder="Ex: Natal, Ano Novo…"
            className="flex-1 max-w-xs border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
          />
          <button onClick={salvar} disabled={salvando} className="px-3 py-1.5 text-sm rounded-lg bg-brand text-white disabled:opacity-50">
            Salvar
          </button>
          <button onClick={() => { setTexto(titulo); setEditando(false) }} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 text-gray-600">
            Cancelar
          </button>
        </div>
      ) : titulo ? (
        <button onClick={() => setEditando(true)} className="group flex items-center gap-2 mt-0.5">
          <span className="text-2xl font-bold text-brand">🎉 {titulo}</span>
          <span className="text-xs text-gray-400 group-hover:text-gray-600">✏️ editar</span>
        </button>
      ) : (
        <button onClick={() => setEditando(true)} className="text-xs text-brand-light hover:underline mt-0.5">
          + Adicionar título para este dia (ex: Natal)
        </button>
      )}
    </div>
  )
}

// ─── Card ──────────────────────────────────────────────────────────────────────
function EncomendaCard({ enc: e, mostrarData, highlighted, onFlags, onEdit, onPrint, onIrParaDia }) {
  const [parcialOpen, setParcialOpen] = useState(false)
  const [parcialInput, setParcialInput] = useState('')

  const cor = STATUS_COR[statusEncomenda(e)]
  const isEntrega = e.tipoEntrega === 'ENTREGA'
  const parcialVal = Number(e.pagamentoParcial || 0)
  const restante = Math.max(0, Number(e.total) - parcialVal)

  const toggleCancelado = (ev) => {
    ev.preventDefault()
    if (e.cancelado) {
      if (window.confirm('Reativar esta encomenda?')) onFlags({ cancelado: false })
    } else if (window.confirm(`Cancelar a encomenda #${e.numeroEncomenda} de ${e.clienteNome}?`)) {
      onFlags({ cancelado: true })
    }
  }

  const confirmParcial = () => {
    const val = parseFloat(parcialInput.replace(',', '.'))
    if (isNaN(val) || val < 0) return
    onFlags({ pagamentoParcial: val === 0 ? null : val })
    setParcialOpen(false)
    setParcialInput('')
  }

  return (
    <div
      id={`encomenda-${e.id}`}
      className={`${cor.card} rounded-xl border shadow-sm overflow-hidden transition-colors relative ${highlighted ? 'ring-4 ring-brand ring-offset-2' : ''}`}
      style={e.cancelado ? { filter: 'grayscale(0.6)' } : undefined}
    >
      {cor.wm && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden" aria-hidden="true">
          <span
            style={{
              fontSize: '80px', fontWeight: 900, letterSpacing: '0.05em', color: cor.wmColor,
              opacity: 0.18, transform: 'rotate(-30deg)', whiteSpace: 'nowrap', userSelect: 'none', lineHeight: 1,
            }}
          >
            {cor.wm}
          </span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between px-4 py-3 border-b border-gray-100">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-bold text-brand text-2xl">#{e.numeroEncomenda}</span>
          <span className="text-gray-700 font-medium">{e.clienteNome}</span>
          <span className="text-sm font-semibold text-gray-700 bg-white/70 px-2 py-0.5 rounded-full">🕐 {e.horaEntrega}</span>
          {mostrarData && (
            <button onClick={onIrParaDia} className="text-sm font-semibold text-brand bg-white/70 px-2 py-0.5 rounded-full hover:underline">
              📅 {fmtDia(e.dataEntrega)} ({DIAS_CURTO[diaSemana(e.dataEntrega)]})
            </button>
          )}
          <label className={`flex items-center gap-1 text-xs font-semibold cursor-pointer select-none ${e.pago ? 'text-amber-700' : 'text-gray-400'}`}>
            <input
              type="checkbox"
              checked={!!e.pago}
              onChange={(ev) => onFlags({ pago: ev.target.checked })}
              className="w-3.5 h-3.5 accent-amber-600 rounded"
            />
            Pago
          </label>
          <button
            type="button"
            onClick={() => onFlags({ separado: !e.separado })}
            title={e.separado ? 'Clique para marcar como NÃO separado' : 'Clique quando a encomenda estiver separada'}
            className={`text-xs font-bold px-2.5 py-1 rounded-full border-2 transition-colors ${
              e.separado
                ? 'bg-teal-600 border-teal-600 text-white hover:bg-teal-700'
                : 'bg-white/80 border-dashed border-gray-400 text-gray-500 hover:border-teal-500 hover:text-teal-700'
            }`}
          >
            {e.separado ? '📦 Separado ✓' : '⏳ Não separado'}
          </button>
        </div>
        <div className="flex flex-col items-end gap-0.5 shrink-0">
          <span className="font-bold text-brand">{fmt(e.total)}</span>
          {parcialVal > 0 && (
            <span className="text-xs text-orange-600 font-medium">Sinal: {fmt(parcialVal)} · Restante: {fmt(restante)}</span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-2">
        <div className="flex gap-3 text-sm flex-wrap">
          <span className={`font-medium ${isEntrega ? 'text-purple-700' : 'text-green-700'}`}>
            {isEntrega ? '🛵 Entrega' : '🏪 Retirada'}
          </span>
          <span className="text-gray-500">{PAG[e.formaPagamento] || e.formaPagamento}</span>
          {e.trocoPara && <span className="text-gray-500">Troco p/ {fmt(e.trocoPara)}</span>}
          <span className="text-gray-500">📞 {e.whatsappCliente}</span>
        </div>
        <p className="text-sm text-gray-600">
          {e.itens.map((i) => `${fmtQtd(i.quantidade, isKiloItem(i))} ${i.nomeAvulso ?? i.produto?.nome ?? '(produto removido)'}`).join(' · ')}
        </p>
        {isEntrega && e.rua && (
          <p className="text-sm text-gray-500">
            📍 {e.rua}, {e.numero} — {e.bairro}{e.referencia && ` · ${e.referencia}`}
          </p>
        )}
      </div>

      {/* Marcações */}
      <div className="flex flex-wrap gap-x-4 gap-y-2 px-4 py-2 border-t border-gray-100 bg-white/50">
        {[
          { key: 'avisado',     label: 'Avisado',    accent: 'accent-purple-600', text: 'text-purple-700' },
          { key: 'impresso',    label: 'Impresso',   accent: 'accent-blue-600',   text: 'text-blue-700' },
          { key: 'saiuEntrega', label: 'Saiu',       accent: 'accent-green-600',  text: 'text-green-700' },
          { key: 'finalizado',  label: 'Finalizado', accent: 'accent-red-600',    text: 'text-red-700' },
        ].map(({ key, label, accent, text }) => (
          <label key={key} className={`flex items-center gap-1.5 text-sm cursor-pointer select-none ${e[key] ? `${text} font-semibold` : 'text-gray-500'}`}>
            <input
              type="checkbox"
              checked={!!e[key]}
              onChange={(ev) => onFlags({ [key]: ev.target.checked })}
              className={`w-4 h-4 rounded ${accent}`}
            />
            {label}
          </label>
        ))}
        <label className="flex items-center gap-1.5 text-sm text-red-600 cursor-pointer select-none ml-auto">
          <input
            type="checkbox"
            checked={!!e.cancelado}
            onChange={() => {}}
            onClick={toggleCancelado}
            className="w-4 h-4 accent-red-600 rounded cursor-pointer"
          />
          Cancelado
        </label>
      </div>

      {/* Ações */}
      <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-gray-100">
        <button onClick={onEdit} className="text-xs px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium">
          ✏️ Editar
        </button>
        <button onClick={onPrint} className="text-xs px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 font-medium">
          🖨️ Imprimir
        </button>
        <a
          href={linkWhatsApp(e.whatsappCliente)}
          target="_blank"
          rel="noreferrer"
          className="text-xs px-3 py-1.5 rounded-lg bg-green-50 text-green-700 hover:bg-green-100 font-medium"
        >
          📱 WhatsApp
        </a>
        {parcialOpen ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-gray-500 font-medium">R$</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={parcialInput}
              onChange={(ev) => setParcialInput(ev.target.value)}
              onKeyDown={(ev) => ev.key === 'Enter' && confirmParcial()}
              className="w-24 border border-orange-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              placeholder="0,00"
              autoFocus
            />
            <button onClick={confirmParcial} className="text-xs px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 font-medium">
              Confirmar
            </button>
            <button onClick={() => { setParcialOpen(false); setParcialInput('') }} className="text-xs px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200 font-medium">
              ✕
            </button>
          </div>
        ) : (
          <button
            onClick={() => { setParcialInput(parcialVal > 0 ? String(parcialVal) : ''); setParcialOpen(true) }}
            className={`text-xs px-3 py-1.5 rounded-lg font-medium ${parcialVal > 0 ? 'bg-orange-100 text-orange-700 hover:bg-orange-200' : 'bg-orange-50 text-orange-700 hover:bg-orange-100'}`}
          >
            💲 {parcialVal > 0 ? `Sinal: ${fmt(parcialVal)}` : 'Pagamento parcial'}
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Formulário (nova / editar) ────────────────────────────────────────────────
const inputCls = 'w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand'

function Campo({ label, obrigatorio, children, className = '' }) {
  return (
    <div className={className}>
      <label className="block text-xs font-medium text-gray-600 mb-1">
        {label}{obrigatorio && <span className="text-red-500"> *</span>}
      </label>
      {children}
    </div>
  )
}

function EncomendaForm({ encomenda, dataInicial, taxaPadrao, onClose, onSalvo }) {
  const editando = !!encomenda
  const [f, setF] = useState(() => editando
    ? {
        dataEntrega: encomenda.dataEntrega,
        horaEntrega: encomenda.horaEntrega,
        clienteNome: encomenda.clienteNome,
        whatsappCliente: encomenda.whatsappCliente,
        tipoEntrega: encomenda.tipoEntrega,
        rua: encomenda.rua || '',
        numero: encomenda.numero || '',
        bairro: encomenda.bairro || '',
        referencia: encomenda.referencia || '',
        formaPagamento: encomenda.formaPagamento,
        trocoPara: encomenda.trocoPara != null ? String(encomenda.trocoPara) : '',
        taxaEntrega: String(Number(encomenda.taxaEntrega)),
      }
    : {
        dataEntrega: dataInicial,
        horaEntrega: '',
        clienteNome: '',
        whatsappCliente: '',
        tipoEntrega: 'RETIRADA',
        rua: '', numero: '', bairro: '', referencia: '',
        formaPagamento: '',
        trocoPara: '',
        taxaEntrega: String(taxaPadrao || 0),
      })
  const [itens, setItens] = useState(() => editando
    ? encomenda.itens
        .filter((i) => i.produtoId || i.nomeAvulso)
        .map((i) => (i.nomeAvulso
          ? { avulso: true, produtoId: null, nome: i.nomeAvulso, preco: Number(i.precoUnitario), categoria: '', kilo: false, quantidade: i.quantidade, totalItem: Number(i.totalItem) }
          : {
              produtoId: i.produtoId,
              nome: i.produto?.nome ?? '(produto removido)',
              categoria: i.produto?.categoria?.nome ?? '',
              kilo: isKiloItem(i),
              quantidade: i.quantidade,
              totalItem: Number(i.totalItem),
            }))
    : [])
  const [produtos, setProdutos] = useState([])
  const [novo, setNovo] = useState({ produtoId: '', qtd: '' })
  const [avulso, setAvulso] = useState(null) // { nome, preco, qtd } quando o formulário de produto fora do catálogo está aberto
  const [precos, setPrecos] = useState(() => editando ? { subtotal: Number(encomenda.subtotal), erro: '' } : { subtotal: 0, erro: '' })
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const itensOriginais = useRef(editando ? itens.map(chaveItem).join('|') : null)

  useEffect(() => {
    api.get('/api/admin/produtos').then(({ data }) => setProdutos(data)).catch(() => {})
  }, [])

  // Prévia de preços pelo cardápio (na edição, mantém o preço combinado se os itens não mudaram)
  useEffect(() => {
    const chave = itens.map(chaveItem).join('|')
    if (itens.length === 0) { setPrecos({ subtotal: 0, erro: '' }); return }
    if (editando && chave === itensOriginais.current) {
      setPrecos({ subtotal: Number(encomenda.subtotal), erro: '' })
      setItens((prev) => prev.map((it, idx) => ({ ...it, totalItem: Number(encomenda.itens.filter((x) => x.produtoId || x.nomeAvulso)[idx]?.totalItem ?? it.totalItem) })))
      return
    }
    let ativo = true
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post('/api/admin/encomendas/precos', {
          itens: itens.map(itemParaApi),
        })
        if (!ativo) return
        setPrecos({ subtotal: data.subtotal, erro: '' })
        setItens((prev) => prev.map((it, idx) => ({ ...it, totalItem: data.itens[idx]?.totalItem ?? it.totalItem })))
      } catch (err) {
        if (ativo) setPrecos((p) => ({ ...p, erro: err.response?.data?.error || 'Erro ao calcular preços' }))
      }
    }, 250)
    return () => { ativo = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itens.map(chaveItem).join('|')])

  const set = (campo) => (ev) => setF((x) => ({ ...x, [campo]: ev.target.value }))

  const produtoSel = produtos.find((p) => p.id === parseInt(novo.produtoId))
  const novoKilo = produtoSel?.categoria?.tipo === 'KILO'

  const adicionar = () => {
    if (!produtoSel) return
    const qtd = parseInt(novo.qtd) || (novoKilo ? 0 : 1)
    if (qtd <= 0) { alert(novoKilo ? 'Informe o peso em gramas' : 'Informe a quantidade'); return }
    setItens((prev) => {
      const idx = prev.findIndex((i) => i.produtoId === produtoSel.id)
      if (idx >= 0) return prev.map((i, k) => (k === idx ? { ...i, quantidade: i.quantidade + qtd } : i))
      return [...prev, {
        produtoId: produtoSel.id,
        nome: produtoSel.nome,
        categoria: produtoSel.categoria?.nome ?? '',
        kilo: novoKilo,
        quantidade: qtd,
        totalItem: 0,
      }]
    })
    setNovo({ produtoId: '', qtd: '' })
  }

  // Produto fora do catálogo: nome e valor digitados
  const adicionarAvulso = () => {
    const nome = avulso.nome.trim()
    const preco = Number(String(avulso.preco).replace(',', '.'))
    const qtd = parseInt(avulso.qtd) || 1
    if (!nome) { alert('Informe o nome do produto'); return }
    if (!(preco > 0)) { alert('Informe o valor do produto'); return }
    if (qtd <= 0) { alert('Informe a quantidade'); return }
    const precoR = Math.round(preco * 100) / 100
    setItens((prev) => {
      const idx = prev.findIndex((i) => i.avulso && i.nome.toLowerCase() === nome.toLowerCase() && i.preco === precoR)
      if (idx >= 0) return prev.map((i, k) => (k === idx ? { ...i, quantidade: i.quantidade + qtd, totalItem: precoR * (i.quantidade + qtd) } : i))
      return [...prev, { avulso: true, produtoId: null, nome, preco: precoR, categoria: '', kilo: false, quantidade: qtd, totalItem: precoR * qtd }]
    })
    setAvulso(null)
  }

  const mudarQtd = (idx, delta) => setItens((prev) => prev.map((i, k) => {
    if (k !== idx) return i
    const passo = i.kilo ? 100 : 1
    return { ...i, quantidade: Math.max(passo, i.quantidade + delta * passo) }
  }))

  const remover = (idx) => setItens((prev) => prev.filter((_, k) => k !== idx))

  const entrega = f.tipoEntrega === 'ENTREGA'
  const taxa = entrega ? parseFloat(f.taxaEntrega) || 0 : 0
  const total = precos.subtotal + taxa

  // Produtos agrupados por categoria (todos os cadastrados, inclusive indisponíveis)
  const grupos = []
  for (const p of produtos) {
    const nomeCat = p.categoria?.nome || 'Outros'
    let g = grupos.find((x) => x.nome === nomeCat)
    if (!g) { g = { nome: nomeCat, produtos: [] }; grupos.push(g) }
    g.produtos.push(p)
  }

  const salvar = async () => {
    setErro('')
    const faltando = []
    if (!f.dataEntrega) faltando.push('data')
    if (!f.horaEntrega) faltando.push('horário')
    if (!f.clienteNome.trim()) faltando.push('nome')
    if (f.whatsappCliente.replace(/\D/g, '').length < 10) faltando.push('WhatsApp com DDD')
    if (entrega && (!f.rua.trim() || !f.numero.trim() || !f.bairro.trim())) faltando.push('endereço (rua, número e bairro)')
    if (itens.length === 0) faltando.push('ao menos 1 item')
    if (!f.formaPagamento) faltando.push('forma de pagamento')
    if (faltando.length) { setErro(`Preencha: ${faltando.join(', ')}.`); return }

    setSalvando(true)
    const payload = {
      dataEntrega: f.dataEntrega,
      horaEntrega: f.horaEntrega,
      clienteNome: f.clienteNome.trim(),
      whatsappCliente: f.whatsappCliente.trim(),
      tipoEntrega: f.tipoEntrega,
      rua: f.rua.trim() || null,
      numero: f.numero.trim() || null,
      bairro: f.bairro.trim() || null,
      referencia: f.referencia.trim() || null,
      formaPagamento: f.formaPagamento,
      trocoPara: f.formaPagamento === 'DINHEIRO' && f.trocoPara !== '' ? parseFloat(f.trocoPara) : null,
      taxaEntrega: taxa,
      itens: itens.map(itemParaApi),
    }
    try {
      const { data } = editando
        ? await api.put(`/api/admin/encomendas/${encomenda.id}`, payload)
        : await api.post('/api/admin/encomendas', payload)
      onSalvo(data)
    } catch (err) {
      setErro(err.response?.data?.error || 'Erro ao salvar encomenda')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Modal
      title={editando ? `Editar encomenda #${encomenda.numeroEncomenda}` : 'Nova encomenda'}
      onClose={onClose}
      size="xl"
      footer={
        <>
          {erro && <p className="text-sm text-red-600 mr-auto self-center">{erro}</p>}
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50">
            Fechar
          </button>
          <button onClick={salvar} disabled={salvando} className="px-4 py-2 text-sm rounded-lg bg-brand text-white hover:bg-brand-light disabled:opacity-50">
            {salvando ? 'Salvando…' : editando ? 'Salvar' : 'Criar encomenda'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {/* Quando */}
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Data" obrigatorio>
            <input type="date" value={f.dataEntrega} min={editando ? undefined : today()} onChange={set('dataEntrega')} className={inputCls} />
          </Campo>
          <Campo label="Horário" obrigatorio>
            <input type="time" value={f.horaEntrega} onChange={set('horaEntrega')} className={inputCls} />
          </Campo>
        </div>

        {/* Cliente */}
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Nome do cliente" obrigatorio>
            <input type="text" value={f.clienteNome} onChange={set('clienteNome')} className={inputCls} />
          </Campo>
          <Campo label="WhatsApp (com DDD)" obrigatorio>
            <input type="tel" value={f.whatsappCliente} onChange={set('whatsappCliente')} placeholder="17 99999-9999" className={inputCls} />
          </Campo>
        </div>

        {/* Tipo de entrega */}
        <Campo label="Tipo" obrigatorio>
          <select value={f.tipoEntrega} onChange={set('tipoEntrega')} className={inputCls}>
            <option value="RETIRADA">🏪 Retirada</option>
            <option value="ENTREGA">🛵 Entrega</option>
          </select>
        </Campo>

        {entrega && (
          <div className="grid grid-cols-3 gap-3">
            <Campo label="Rua" obrigatorio className="col-span-2">
              <input type="text" value={f.rua} onChange={set('rua')} className={inputCls} />
            </Campo>
            <Campo label="Número" obrigatorio>
              <input type="text" value={f.numero} onChange={set('numero')} className={inputCls} />
            </Campo>
            <Campo label="Bairro" obrigatorio className="col-span-2">
              <input type="text" value={f.bairro} onChange={set('bairro')} className={inputCls} />
            </Campo>
            <Campo label="Referência">
              <input type="text" value={f.referencia} onChange={set('referencia')} className={inputCls} />
            </Campo>
          </div>
        )}

        {/* Itens */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-2">Itens<span className="text-red-500"> *</span></label>
          <div className="space-y-1.5 mb-2">
            {itens.map((item, idx) => (
              <div key={item.avulso ? `a-${idx}` : item.produtoId} className="bg-gray-50 rounded-lg px-3 py-2 flex items-center gap-2">
                <span className="flex-1 text-sm text-gray-700 truncate">
                  {fmtQtd(item.quantidade, item.kilo)} {item.kilo || !item.categoria ? item.nome : `${item.categoria} - ${item.nome}`}
                  {item.avulso && (
                    <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide bg-amber-100 text-amber-700 rounded px-1.5 py-0.5">
                      fora do catálogo · {fmt(item.preco)} un
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button type="button" onClick={() => mudarQtd(idx, -1)} className="w-6 h-6 rounded bg-gray-200 text-gray-700 hover:bg-gray-300 text-sm font-bold leading-none">−</button>
                  <button type="button" onClick={() => mudarQtd(idx, 1)} className="w-6 h-6 rounded bg-gray-200 text-gray-700 hover:bg-gray-300 text-sm font-bold leading-none">+</button>
                </div>
                <span className="text-sm font-medium text-gray-700 w-20 text-right shrink-0">{fmt(item.totalItem)}</span>
                <button type="button" onClick={() => remover(idx)} className="text-red-400 hover:text-red-600 text-xl leading-none shrink-0">×</button>
              </div>
            ))}
            {itens.length === 0 && <p className="text-xs text-gray-400 px-1">Nenhum item ainda.</p>}
          </div>

          <div className="flex gap-2 flex-wrap">
            <select
              value={novo.produtoId}
              onChange={(ev) => setNovo({ produtoId: ev.target.value, qtd: '' })}
              className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
            >
              <option value="">Selecionar produto…</option>
              {grupos.map((g) => (
                <optgroup key={g.nome} label={g.nome}>
                  {g.produtos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}{!p.disponivel ? ' (sem estoque)' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <input
              type="number"
              min="1"
              value={novo.qtd}
              onChange={(ev) => setNovo((x) => ({ ...x, qtd: ev.target.value }))}
              onKeyDown={(ev) => ev.key === 'Enter' && adicionar()}
              className="w-24 border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-brand"
              placeholder={novoKilo ? 'gramas' : 'qtd (1)'}
            />
            <button
              type="button"
              onClick={adicionar}
              disabled={!novo.produtoId}
              className="px-3 py-1.5 text-sm rounded-lg bg-brand text-white hover:bg-brand-light disabled:opacity-40 shrink-0"
            >
              + Adicionar
            </button>
          </div>

          {avulso ? (
            <div className="mt-2 p-2.5 rounded-lg border border-amber-200 bg-amber-50 flex gap-2 flex-wrap items-center">
              <input
                type="text"
                autoFocus
                value={avulso.nome}
                onChange={(ev) => setAvulso((x) => ({ ...x, nome: ev.target.value }))}
                onKeyDown={(ev) => ev.key === 'Enter' && adicionarAvulso()}
                placeholder="Nome do produto"
                maxLength={80}
                className="flex-1 min-w-[10rem] border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <input
                type="text"
                inputMode="decimal"
                value={avulso.preco}
                onChange={(ev) => setAvulso((x) => ({ ...x, preco: ev.target.value }))}
                onKeyDown={(ev) => ev.key === 'Enter' && adicionarAvulso()}
                placeholder="Valor un. (R$)"
                className="w-28 border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <input
                type="number"
                min="1"
                value={avulso.qtd}
                onChange={(ev) => setAvulso((x) => ({ ...x, qtd: ev.target.value }))}
                onKeyDown={(ev) => ev.key === 'Enter' && adicionarAvulso()}
                placeholder="qtd (1)"
                className="w-20 border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <button type="button" onClick={adicionarAvulso} className="px-3 py-1.5 text-sm rounded-lg bg-amber-500 text-white hover:bg-amber-600 shrink-0">
                + Adicionar
              </button>
              <button type="button" onClick={() => setAvulso(null)} className="px-2 py-1.5 text-sm text-gray-500 hover:text-gray-700 shrink-0">
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAvulso({ nome: '', preco: '', qtd: '' })}
              className="mt-2 text-sm text-amber-700 hover:text-amber-800 font-medium"
            >
              + Produto fora do catálogo
            </button>
          )}
          {precos.erro && <p className="text-xs text-red-500 mt-1">{precos.erro}</p>}
        </div>

        {/* Pagamento */}
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Pagamento" obrigatorio>
            <select value={f.formaPagamento} onChange={(ev) => setF((x) => ({ ...x, formaPagamento: ev.target.value, trocoPara: '' }))} className={inputCls}>
              <option value="">Selecionar…</option>
              <option value="PIX">📱 Pix</option>
              <option value="MAQUINA">💳 Cartão/QR</option>
              <option value="DINHEIRO">💵 Dinheiro</option>
            </select>
          </Campo>
          {entrega && (
            <Campo label="Taxa entrega (R$)">
              <input type="number" min="0" step="0.01" value={f.taxaEntrega} onChange={set('taxaEntrega')} className={inputCls} />
            </Campo>
          )}
          {f.formaPagamento === 'DINHEIRO' && (
            <Campo label="Troco para (R$)">
              <input type="number" min="0" step="0.01" value={f.trocoPara} onChange={set('trocoPara')} className={inputCls} />
            </Campo>
          )}
        </div>

        <div className="flex justify-end gap-4 text-sm text-gray-500 border-t pt-3">
          <span>Itens: <b className="text-gray-700">{fmt(precos.subtotal)}</b></span>
          {entrega && <span>Taxa: <b className="text-gray-700">{fmt(taxa)}</b></span>}
          <span>Total: <b className="text-brand text-base">{fmt(total)}</b></span>
        </div>
      </div>
    </Modal>
  )
}
