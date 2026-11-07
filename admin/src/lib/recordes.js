// Helpers compartilhados entre Relatórios e Caixa para os recordes por dia da semana.

// Categoria especial dos feriados (o backend usa 0=Dom..6=Sáb e 7=Feriado)
export const FERIADO = 7

// Ordem de exibição: segunda primeiro, feriado por último
export const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0, FERIADO]

export const NOMES_DIA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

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
