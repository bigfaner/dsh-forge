import { useRef } from 'react'
import type { ReactNode } from 'react'
import { Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { IconRefreshOutlineRegular, IconSearchOutlineRegular } from './icons.js'

export interface SearchInputProps {
  readonly value: string
  readonly onValueChange: (next: string) => void
  readonly placeholder?: string
  readonly className?: string
  readonly anchor?: string
}

export function SearchInput({
  value,
  onValueChange,
  placeholder,
  className,
  anchor,
}: SearchInputProps): ReactNode {
  const inputRef = useRef<HTMLInputElement>(null)
  const hasValue = value.length > 0

  function reset(): void {
    onValueChange('')
    inputRef.current?.focus()
  }

  return (
    <span
      className={
        className === undefined ? 'dswf-search' : `dswf-search ${className}`
      }
      data-dswf-search={anchor}
    >
      <Input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={placeholder}
        icon={<IconSearchOutlineRegular />}
        className="dswf-search-input"
        onChange={(event) => onValueChange(event.currentTarget.value)}
      />
      {hasValue ? (
        <button
          type="button"
          className="dswf-search-reset"
          aria-label="重置"
          data-dswf-search-reset=""
          onClick={reset}
        >
          <IconRefreshOutlineRegular />
        </button>
      ) : null}
    </span>
  )
}
