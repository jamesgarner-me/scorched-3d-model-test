import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { ModelDirectory } from '@/components/model-directory'
import type { ModelSite } from '@/lib/models'

const sites: ModelSite[] = [
  {
    folder: 'grok-4.6',
    name: 'Grok 4.6',
    lab: 'xAI',
    harness: 'Cursor',
    status: 'live',
    url: 'https://scorched-3d-grok-46.vercel.app',
  },
  {
    folder: 'opus-5',
    name: 'Opus 5',
    lab: 'Anthropic',
    harness: 'Claude Code',
    status: 'live',
    url: 'https://scorched-3d-opus-5.vercel.app',
  },
  {
    folder: 'sonnet-5',
    name: 'Sonnet 5',
    lab: 'Anthropic',
    harness: 'Claude Code',
    status: 'pending',
  },
]

describe('ModelDirectory', () => {
  // The whole purpose of the page: every deployed build can be launched as
  // player versus computer or as a computer versus computer demo, in page
  // order, each announced as leaving the site.
  it('offers a play link and a demo link for every deployed build', () => {
    render(<ModelDirectory sites={sites} />)

    expect(screen.getAllByRole('listitem')).toHaveLength(sites.length)

    const play = screen.getByRole('link', { name: /^Play Grok 4\.6/ })
    expect(play).toHaveAttribute('href', 'https://scorched-3d-grok-46.vercel.app')
    expect(play).toHaveAttribute('target', '_blank')
    expect(play).toHaveAttribute('rel', 'noopener noreferrer')
    expect(play).toHaveAccessibleName(expect.stringContaining('opens in a new tab'))

    const demo = screen.getByRole('link', { name: /^Demo Grok 4\.6/ })
    expect(demo).toHaveAttribute('href', 'https://scorched-3d-grok-46.vercel.app/?mode=demo')
    expect(demo).toHaveAttribute('target', '_blank')
    expect(demo).toHaveAttribute('rel', 'noopener noreferrer')

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://scorched-3d-opus-5.vercel.app',
      'https://scorched-3d-opus-5.vercel.app/?mode=demo',
      'https://scorched-3d-grok-46.vercel.app',
      'https://scorched-3d-grok-46.vercel.app/?mode=demo',
    ])
  })

  // One section per lab, labs alphabetical whatever order the builds arrive in,
  // and none for a lab with nothing to show. Lab names are asserted as written
  // ("xAI", not "XAI") because the capitals on screen come from CSS alone.
  it('groups builds into a labelled section per lab, omitting empty labs', () => {
    render(<ModelDirectory sites={sites} />)

    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(headings.map((heading) => heading.textContent)).toEqual(['Anthropic', 'xAI'])
    expect(screen.getAllByRole('region')).toHaveLength(2)

    const buildsBy = (lab: string) => {
      const section = screen.getByRole('region', { name: lab })
      const list = within(section).getByRole('list', { name: `${lab} builds` })
      return within(list)
        .getAllByRole('listitem')
        .map((item) => within(item).getByText(/^(Grok|Opus|Sonnet) /).textContent)
    }
    expect(buildsBy('Anthropic')).toEqual(['Opus 5', 'Sonnet 5'])
    expect(buildsBy('xAI')).toEqual(['Grok 4.6'])
  })

  // The given order is recency, so it must survive grouping rather than being
  // re-sorted by name.
  it('keeps the given order within a lab', () => {
    render(<ModelDirectory sites={[...sites].reverse()} />)

    const section = screen.getByRole('region', { name: 'Anthropic' })
    expect(
      within(section)
        .getAllByText(/^(Opus|Sonnet) 5$/)
        .map((name) => name.textContent),
    ).toEqual(['Sonnet 5', 'Opus 5'])
  })

  // The section heading already names the lab, so cards must not repeat it.
  it('does not repeat the lab on each card', () => {
    render(<ModelDirectory sites={sites} />)

    for (const item of screen.getAllByRole('listitem')) {
      expect(item).not.toHaveTextContent(/xAI|Anthropic/)
    }
  })

  // A model folder can be committed before its Vercel project exists, and a
  // link with nowhere to go is worse than no link: the row must still render,
  // say so, offer neither launch, and stay out of the tab order.
  it('renders a build with no deployment as an inert row rather than links', async () => {
    const user = userEvent.setup()
    render(<ModelDirectory sites={sites} />)

    expect(screen.queryByRole('link', { name: /Sonnet 5/ })).not.toBeInTheDocument()
    expect(screen.getByText('Sonnet 5')).toBeVisible()
    expect(screen.getByText('Not deployed')).toBeVisible()

    for (const name of [/^Play Opus/, /^Demo Opus/, /^Play Grok/, /^Demo Grok/]) {
      await user.tab()
      expect(screen.getByRole('link', { name })).toHaveFocus()
    }

    // Nothing else in the list is focusable, so focus falls out of it entirely.
    await user.tab()
    expect(document.body).toHaveFocus()
  })
})
