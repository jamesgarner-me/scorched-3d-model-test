import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ModelDirectory } from '@/components/model-directory'
import { StructuredData } from '@/components/structured-data'
import { modelSites, type ModelSite } from '@/lib/models'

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
    folder: 'sonnet-5',
    name: 'Sonnet 5',
    lab: 'Anthropic',
    harness: 'Claude Code',
    status: 'pending',
  },
]

type ItemList = { itemListElement: { url: string }[] }

function readItemList(container: HTMLElement): ItemList {
  // eslint-disable-next-line testing-library/no-node-access
  const script = container.querySelector('script[type="application/ld+json"]')
  return JSON.parse(script?.textContent ?? '{}')
}

describe('StructuredData', () => {
  // Search engines see only this markup, so each deployed build must carry its
  // lab as the creator, and a build with nowhere to go must not be listed.
  it('lists deployed builds with their lab as creator', () => {
    const { container } = render(<StructuredData sites={sites} />)

    expect(readItemList(container).itemListElement).toEqual([
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Grok 4.6',
        url: 'https://scorched-3d-grok-46.vercel.app',
        item: {
          '@type': 'VideoGame',
          name: 'Grok 4.6',
          url: 'https://scorched-3d-grok-46.vercel.app',
          creator: { '@type': 'Organization', name: 'xAI' },
        },
      },
    ])
  })

  // Both are fed the same list, and must present it in the same order.
  it('lists the committed builds in the order the page shows them', () => {
    const { container } = render(
      <>
        <StructuredData sites={modelSites} />
        <ModelDirectory sites={modelSites} />
      </>,
    )

    const shown = screen
      .getAllByRole('link', { name: /^Play / })
      .map((link) => link.getAttribute('href'))
    expect(readItemList(container).itemListElement.map((item) => item.url)).toEqual(shown)
  })
})
