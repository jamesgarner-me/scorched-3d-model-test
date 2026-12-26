import { ModelCard } from '@/components/model-card'
import { groupByLab, type ModelSite } from '@/lib/models'

export function ModelDirectory({ sites }: { sites: readonly ModelSite[] }) {
  return (
    <div className="grid gap-10">
      {groupByLab(sites).map((group) => {
        const headingId = `lab-${group.lab.toLowerCase()}`

        return (
          <section key={group.lab} aria-labelledby={headingId} className="grid gap-4">
            <h2
              id={headingId}
              className="border-b border-amber/20 pb-2 text-sm font-semibold tracking-[0.28em] text-amber uppercase"
            >
              {group.lab}
            </h2>
            <ul aria-label={`${group.lab} builds`} className="grid gap-3">
              {group.sites.map((site) => (
                <li key={site.folder}>
                  <ModelCard site={site} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
