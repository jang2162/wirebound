/**
 * **로고** — 화면 안의 마크가 확정된 원본과 같은 모양인지, 이름이 한 번만 읽히는지 잰다.
 *
 * 로고 링크의 마크는 글자색을 받으려고 코드에 그린다(`src/shell/brand-link.tsx`). 그 사본이 원본 파일에서 갈라지면 여기서 죽는다.
 */
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import small from '../../src/brand/mark-small-current.svg?raw'
import { BrandLink } from '../../src/shell/brand-link'
import { BrandTitle } from '../../src/shell/brand-title'

/** 요소 하나를 «태그 · 속성 · 자식» 으로 편다. 파일마다 다른 것(마스크 이름)과 놓는 자리가 정하는 것(svg 뿌리의 속성)은 뺀다. */
function shape(element: Element): unknown {
  const attributes = [...element.attributes]
    .filter((attribute) => attribute.name !== 'id')
    .map((attribute) => [attribute.name, attribute.name === 'mask' ? attribute.value.replace(/#[^)]*/, '#') : attribute.value])
    .sort()
  return [element.localName, Object.fromEntries(attributes), [...element.children].map(shape)]
}

function drawing(svg: Element): unknown {
  return [svg.getAttribute('viewBox'), [...svg.children].map(shape)]
}

function brandLinks(count: number): Element[] {
  const { container } = render(
    <MemoryRouter>
      {Array.from({ length: count }, (_, index) => (
        <BrandLink key={index} />
      ))}
    </MemoryRouter>,
  )
  return [...container.querySelectorAll('a')]
}

describe('로고 링크', () => {
  it('마크는 작은 크기 원본과 같은 모양이다', () => {
    const source = new DOMParser().parseFromString(small, 'image/svg+xml').documentElement
    const expected = drawing(source)
    expect(JSON.stringify(expected).match(/"path"/g)).toHaveLength(4)
    expect(drawing(brandLinks(1)[0]!.querySelector('svg')!)).toEqual(expected)
  })

  it('둘이 한 화면에 서도 저마다 제 마스크를 가리킨다', () => {
    const ids = brandLinks(2).map((link) => {
      const id = link.querySelector('mask')!.id
      expect(link.querySelector('svg > rect')!.getAttribute('mask')).toBe(`url(#${id})`)
      return id
    })
    expect(new Set(ids).size).toBe(2)
  })
})

describe('로그인 전 화면의 제목', () => {
  it('마크는 장식이고 이름은 글자가 한 번 말한다', () => {
    const { getByRole } = render(<BrandTitle />)
    const title = getByRole('heading', { level: 1, name: 'wirebound' })
    expect(title.querySelector('img')!.getAttribute('alt')).toBe('')
    expect(title.textContent).toBe('wirebound')
  })
})
