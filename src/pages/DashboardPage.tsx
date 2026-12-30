import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CreditCard, Home, PiggyBank, ReceiptText, ShoppingBag, Users, Wallet } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Card, CardHead } from '../components/ui'
import { DonutChart, MonthlyBars } from '../components/Charts'
import { brl, monthName } from '../lib/format'

export function DashboardPage() {
  const { data, filters, setFilters, dashboard } = useData()
  const navigate = useNavigate()

  // Totais por pessoa para o mês/cartão selecionado (ignora filtro de pessoa para permitir clicar em qualquer uma)
  const personExpenseTotals = useMemo(() => {
    const scoped = data.transactions.filter(
      (t) =>
        t.month_payment === filters.month &&
        t.year_payment === filters.year &&
        (!filters.cardId || t.card_id === filters.cardId) &&
        t.amount < 0 &&
        // status efetivo: despesa só conta se status "Pago"
        (data.statuses.find((s) => s.id === t.status_id)?.name?.toLowerCase() === 'pago' ||
          data.statuses.find((s) => s.id === t.status_id)?.name?.toLowerCase() === 'recebido')
    )
    const map = new Map<string, number>()
    for (const t of scoped) {
      const pid = t.person_id || 'sem-pessoa'
      map.set(pid, (map.get(pid) ?? 0) + Math.abs(t.amount))
    }
    return Array.from(map.entries())
      .map(([personId, value]) => {
        const person = data.people.find((p) => p.id === personId)
        const name = personId === 'sem-pessoa' ? 'Sem pessoa' : person?.name ?? personId
        return { personId, name, value }
      })
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value)
  }, [data.transactions, data.people, data.statuses, filters.month, filters.year, filters.cardId])

  const goToPerson = (personId: string) => {
    // Sincroniza os filtros globais com o que está no dashboard antes de navegar,
    // garantindo que Lançamentos abra já com mês/ano/cartão/pessoa aplicados.
    setFilters({
      month: filters.month,
      year: filters.year,
      cardId: filters.cardId,
      personId: personId === 'sem-pessoa' ? '' : personId,
    })
    const params = new URLSearchParams()
    if (personId !== 'sem-pessoa') params.set('pessoa', personId)
    params.set('mes', String(filters.month))
    params.set('ano', String(filters.year))
    if (filters.cardId) params.set('cartao', filters.cardId)
    navigate(`/lancamentos?${params.toString()}`)
  }

  const kpis = [
    { label: 'Receitas', value: dashboard.income, icon: ArrowDownLeft, accent: 'var(--success)', foot: `${dashboard.count} lançamentos no período`, tone: 'positive' },
    { label: 'Gastos fixos', value: dashboard.fixed, icon: Home, accent: '#f59e0b', foot: 'Configurados no resumo' },
    { label: 'Gastos variáveis', value: dashboard.variable, icon: ShoppingBag, accent: 'var(--primary)', foot: 'Cartão, Pix e débito' },
    { label: 'Saldo do mês', value: dashboard.balance, icon: Wallet, accent: dashboard.balance >= 0 ? 'var(--success)' : 'var(--danger)', foot: 'Receitas menos despesas', tone: dashboard.balance >= 0 ? 'positive' : 'negative' },
  ]

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Visão geral</div>
          <h1 className="page-title">Resumo financeiro</h1>
          <p className="page-subtitle">{monthName(filters.month)} de {filters.year} · dados organizados por mês de pagamento</p>
        </div>
        <div className="page-actions">
          <select
            className="select"
            aria-label="Mês"
            value={filters.month}
            onChange={(event) => setFilters({ month: Number(event.target.value) })}
          >
            {Array.from({ length: 12 }, (_, index) => index + 1).map((item) => (
              <option key={item} value={item}>{monthName(item)}</option>
            ))}
          </select>
          <select
            className="select"
            aria-label="Ano"
            value={filters.year}
            onChange={(event) => setFilters({ year: Number(event.target.value) })}
          >
            {Array.from({ length: 5 }, (_, index) => 2026 + index).map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select className="select" aria-label="Pessoa" value={filters.personId} onChange={(event) => setFilters({ personId: event.target.value })}>
            <option value="">Todas as pessoas</option>
            {data.people.map((person) => (
              <option key={person.id} value={person.id}>{person.name}</option>
            ))}
          </select>
          <select className="select" aria-label="Cartão" value={filters.cardId} onChange={(event) => setFilters({ cardId: event.target.value })}>
            <option value="">Todos os cartões</option>
            {data.cards.map((card) => (
              <option key={card.id} value={card.id}>{card.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid kpi" style={{ marginBottom: 16 }}>
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <Card className="kpi-card" key={kpi.label}>
              <div style={{ ['--accent' as string]: kpi.accent }}>
                <div className="kpi-top">
                  <span className="kpi-label">{kpi.label}</span>
                  <span className="kpi-icon"><Icon size={18} /></span>
                </div>
                <div className={`kpi-value ${kpi.tone ?? ''}`}>{brl(kpi.value)}</div>
                <div className="kpi-foot">{kpi.foot}</div>
              </div>
            </Card>
          )
        })}
      </div>

      <div className="grid two" style={{ marginBottom: 16 }}>
        <Card>
          <CardHead title="Evolução mensal" hint="Receitas x despesas nos últimos 6 meses" />
          <div className="card-body"><MonthlyBars data={dashboard.monthly} /></div>
        </Card>
        <Card>
          <CardHead title="Despesas por categoria" hint="Participação no mês selecionado" />
          <div className="card-body">
            <DonutChart data={dashboard.categories} centerLabel="Total" centerValue={brl(dashboard.expenses)} />
          </div>
        </Card>
      </div>

      <div className="grid three" style={{ marginBottom: 16 }}>
        {personExpenseTotals.length > 0 && (
          <Card>
            <CardHead title="Gastos por pessoa" hint="Clique para ver todos os lançamentos da pessoa no mês" action={<Users size={17} color="var(--muted)" />} />
            <div className="card-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {personExpenseTotals.map((person) => (
                  <div
                    key={person.personId}
                    className="list-row"
                    style={{ cursor: 'pointer' }}
                    onClick={() => goToPerson(person.personId)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') goToPerson(person.personId) }}
                  >
                    <div className="list-main">
                      <div className="list-title">{person.name}</div>
                      <div className="list-sub">{monthName(filters.month)}/{filters.year}</div>
                    </div>
                    <span className="list-value">{brl(person.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        )}
        <Card>
          <CardHead title="Cartões" hint="Faturas do mês e limite utilizado" action={<CreditCard size={17} color="var(--muted)" />} />
          <div className="card-body">
            {dashboard.cards.length ? dashboard.cards.map((card) => (
              <div key={card.id} style={{ marginBottom: 14 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>{card.name}</strong>
                  <span className="list-value" style={{ fontSize: 13 }}>{brl(card.value)}</span>
                </div>
                <div style={{ marginTop: 7 }}>
                  <div className="progress"><span style={{ width: `${card.percent}%` }} /></div>
                  <div className="kpi-foot">{card.percent}% de {brl(card.limit)}</div>
                </div>
              </div>
            )) : <p className="inline-note">Nenhum cartão com lançamentos neste mês.</p>}
          </div>
        </Card>

        <Card>
          <CardHead title="A receber" hint="Lançamentos marcados como devendo" action={<ArrowUpRight size={17} color="var(--warning)" />} />
          <div className="card-body">
            {dashboard.owedByPeople.length ? dashboard.owedByPeople.map((person) => (
              <div
                key={person.id}
                className="list-row"
                style={{ cursor: 'pointer' }}
                onClick={() => goToPerson(person.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') goToPerson(person.id) }}
              >
                <div className="list-main">
                  <div className="list-title">{person.name}</div>
                  <div className="list-sub">Pendente de acerto</div>
                </div>
                <span className="list-value warning">{brl(person.value)}</span>
              </div>
            )) : <p className="inline-note">Nada pendente neste mês.</p>}
          </div>
        </Card>

        <Card>
          <CardHead title="Recebidos" hint="Valores já acertados por pessoa" action={<ReceiptText size={17} color="var(--success)" />} />
          <div className="card-body">
            {dashboard.settledByPeople.length ? dashboard.settledByPeople.slice(0, 6).map((person) => (
              <div
                key={person.id}
                className="list-row"
                style={{ cursor: 'pointer' }}
                onClick={() => goToPerson(person.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') goToPerson(person.id) }}
              >
                <div className="list-main">
                  <div className="list-title">{person.name}</div>
                  <div className="list-sub">Acertado</div>
                </div>
                <span className="list-value positive">{brl(person.value)}</span>
              </div>
            )) : <p className="inline-note">Nenhum valor recebido neste mês.</p>}
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="Cofrinhos" hint="Metas de reserva e investimento" action={<PiggyBank size={17} color="var(--muted)" />} />
        <div className="card-body grid three">
          {data.savings.map((saving) => {
            const percent = saving.target > 0 ? Math.round((saving.current / saving.target) * 100) : 0
            return (
              <div key={saving.id}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>{saving.icon} {saving.name}</strong>
                  <span className="badge primary">{percent}%</span>
                </div>
                <div style={{ marginTop: 8 }}>
                  <div className="progress"><span style={{ width: `${Math.min(100, percent)}%`, ['--bar-color' as string]: saving.color }} /></div>
                  <div className="kpi-foot">{brl(saving.current)} de {brl(saving.target)}</div>
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <p className="inline-note" style={{ marginTop: 18 }}>
        Valores calculados a partir dos lançamentos efetivados (Pago/Recebido) e das regras em Catálogos → Config do resumo.
        As categorias e pessoas exibidas são fictícias.
      </p>
    </>
  )
}
