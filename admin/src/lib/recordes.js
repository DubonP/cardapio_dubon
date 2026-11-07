// Helpers compartilhados entre Relatórios e Caixa para os recordes por dia da semana.

// Ordem de exibição: segunda primeiro (diaSemana: 0=Dom..6=Sáb, como o backend)
export const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0]

// "2026-10-12" -> "12/10/26"
export function fmtDataCurta(dateStr) {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

// "2026-10-12" -> 1 (segunda)
export function diaSemanaDe(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
