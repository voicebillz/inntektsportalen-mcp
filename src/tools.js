// =====================================================================
// Verktøy-katalog for Inntektsportalen MCP — ÉN kilde til sannhet.
//
// `registerTools(server, api)` registrerer alle verktøyene på en McpServer.
// Brukes IDENTISK av både den lokale (stdio) og den eksterne (HTTP) serveren,
// slik at regel-/tilgangsstrukturen er nøyaktig den samme uansett transport.
//
// Backend håndhever til slutt all tilgang (default-deny + scopes); MCP-en kan
// aldri gjøre noe brukeren ikke selv kan, og aldri 2FA/sikkerhet, budsjett
// åpne/lukke, eller bruke Assistenten, dashbordet, lån-analysen, verdianalyse
// av bolig eller Boligkjøp (de er bare i appen).
// =====================================================================
import { z } from 'zod'

export function registerTools(server, api) {
  const { apiGet, apiPost, apiPut, apiDelete } = api

  // Hjelper: pakk resultat som MCP text-content (JSON).
  const ok = (data) => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] })
  const fail = (e) => ({ content: [{ type: 'text', text: `Feil: ${e?.message || e}` }], isError: true })
  // Hint til klienten (ChatGPT/Claude bruker dem til å be om bekreftelse):
  // get_/list_ = bare lesing, delete_ og update_budget = kan fjerne data.
  const hints = (name) => {
    const read = /^(get|list)_/.test(name)
    return { readOnlyHint: read, destructiveHint: !read && (/^delete_/.test(name) || name === 'update_budget'), openWorldHint: false }
  }
  const tool = (name, desc, shape, handler) =>
    server.tool(name, desc, shape, hints(name), async (args) => { try { return ok(await handler(args || {})) } catch (e) { return fail(e) } })
  // Oversikten skal vise hvorfor en del mangler (manglende tilgang, utlogget) i stedet for null.
  const soft = (p) => p.catch((e) => ({ feil: e?.message || String(e) }))

  // ---------------- Oversikt (lesing) ----------------
  tool('get_overview', 'Hent en samlet oversikt (budsjett-måneder, inntekt, kostnader, sparing, lån) — et godt utgangspunkt for nøkkeltall. Deler du ikke har gitt tilgang til, får feltet «feil».', {}, async () => {
    const [income, costs, savings, loans, locks] = await Promise.all([
      soft(apiGet('/api/income')),
      soft(apiGet('/api/fixed-costs')),
      soft(apiGet('/api/savings')),
      soft(apiGet('/api/loans')),
      soft(apiGet('/api/budgets/locks'))
    ])
    return { income, fixedCosts: costs, savings, loans, budgetMonths: locks }
  })

  // ---------------- Profil ----------------
  tool('get_profile', 'Hent profilen din.', {}, () => apiGet('/api/profile'))
  tool('update_profile', 'Oppdater profilfelt du selv kan endre (aldri 2FA/passord/sikkerhet). `data` speiler profil-feltene i appen.',
    { data: z.record(z.any()).describe('Objekt med profilfelt som skal oppdateres') },
    ({ data }) => apiPut('/api/profile', data))

  // ---------------- Budsjett (IKKE åpne/lukke perioder) ----------------
  tool('list_budget_months', 'List budsjett-måneder og om de er låst.', {}, () => apiGet('/api/budgets/locks'))
  tool('get_budget', 'Hent budsjett for en måned (format YYYY-MM).',
    { month: z.string().regex(/^\d{4}-\d{2}$/).describe('Måned, f.eks. 2026-06') },
    ({ month }) => apiGet(`/api/budgets/${month}`))
  tool('update_budget', 'Lagre budsjettet for en måned. VIKTIG: lagringen ERSTATTER hele måneden, så hent måneden med get_budget først og send med alle linjene, også de som ikke endres. Kan IKKE åpne eller lukke/låse perioder. `data` speiler budsjett-objektet fra get_budget.',
    { month: z.string().regex(/^\d{4}-\d{2}$/), data: z.record(z.any()) },
    ({ month, data }) => apiPut(`/api/budgets/${month}`, data))

  // ---------------- Lønn / lønnshistorikk / feriepenger ----------------
  tool('get_income', 'Hent inntekt/lønn.', {}, () => apiGet('/api/income'))
  tool('add_income', 'Legg til en inntektslinje. `data` speiler inntekts-feltene.',
    { data: z.record(z.any()) }, ({ data }) => apiPost('/api/income', data))
  tool('update_income', 'Oppdater en inntektslinje.',
    { id: z.string(), data: z.record(z.any()) }, ({ id, data }) => apiPut(`/api/income/${id}`, data))
  tool('delete_income', 'Slett en inntektslinje.', { id: z.string() }, ({ id }) => apiDelete(`/api/income/${id}`))
  tool('get_salary_history', 'Hent lønnshistorikk.', {}, () => apiGet('/api/salary-history'))
  tool('update_salary_history', 'Oppdater lønnshistorikk for et år.',
    { year: z.string(), data: z.record(z.any()) }, ({ year, data }) => apiPut(`/api/salary-history/${year}`, data))
  tool('get_feriepenger', 'Hent feriepenge-innstilling.', {}, () => apiGet('/api/feriepenger'))
  tool('update_feriepenger', 'Oppdater feriepenge-innstilling (f.eks. skru kalkulatoren av/på).',
    { data: z.record(z.any()) }, ({ data }) => apiPut('/api/feriepenger', data))

  // ---------------- Faste kostnader ----------------
  tool('get_fixed_costs', 'Hent faste kostnader.', {}, () => apiGet('/api/fixed-costs'))
  tool('add_fixed_cost', 'Legg til en fast kostnad.', { data: z.record(z.any()) }, ({ data }) => apiPost('/api/fixed-costs', data))
  tool('update_fixed_cost', 'Oppdater en fast kostnad.', { id: z.string(), data: z.record(z.any()) }, ({ id, data }) => apiPut(`/api/fixed-costs/${id}`, data))
  tool('delete_fixed_cost', 'Slett en fast kostnad.', { id: z.string() }, ({ id }) => apiDelete(`/api/fixed-costs/${id}`))

  // ---------------- Sparing ----------------
  tool('get_savings', 'Hent sparing (oversikt/prognose-data).', {}, () => apiGet('/api/savings'))
  tool('add_savings', 'Legg til en sparekonto/-post.', { data: z.record(z.any()) }, ({ data }) => apiPost('/api/savings', data))
  tool('update_savings', 'Oppdater en sparepost.', { id: z.string(), data: z.record(z.any()) }, ({ id, data }) => apiPut(`/api/savings/${id}`, data))

  // ---------------- Lån + inkasso ----------------
  tool('get_loans', 'Hent lån.', {}, () => apiGet('/api/loans'))
  tool('add_loan', 'Legg til et lån.', { data: z.record(z.any()) }, ({ data }) => apiPost('/api/loans', data))
  tool('update_loan', 'Oppdater et lån.', { id: z.string(), data: z.record(z.any()) }, ({ id, data }) => apiPut(`/api/loans/${id}`, data))
  tool('delete_loan', 'Slett et lån.', { id: z.string() }, ({ id }) => apiDelete(`/api/loans/${id}`))
  tool('get_inkasso', 'Hent inkassokrav.', {}, () => apiGet('/api/inkasso'))
  tool('add_inkasso', 'Legg til et inkassokrav.', { data: z.record(z.any()) }, ({ data }) => apiPost('/api/inkasso', data))
  tool('update_inkasso', 'Oppdater et inkassokrav.', { id: z.string(), data: z.record(z.any()) }, ({ id, data }) => apiPut(`/api/inkasso/${id}`, data))

  // ---------------- Skatt + SIFO (kun lesing) ----------------
  tool('calculate_tax', 'Beregn skatt. `data` speiler input-feltene til skatteberegningen i appen.',
    { data: z.record(z.any()) }, ({ data }) => apiPost('/api/tax/calculate', data))
  tool('get_tax_rates', 'Hent gjeldende skattesatser.', {}, () => apiGet('/api/tax/rates'))
  tool('get_sifo', 'Hent SIFO-referansebudsjett.', {}, () => apiGet('/api/sifo'))
  tool('calculate_sifo', 'Beregn SIFO-referansebudsjett for husholdningen din.', {}, () => apiGet('/api/sifo/calculate'))

  return server
}
