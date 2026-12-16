import { useRef, useState } from 'react'
import type { FocusEvent, KeyboardEvent, ReactNode, RefObject } from 'react'
import {
  Checkbox,
  MenuSurface,
  useDismissOnOutsidePointer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { IconChevronDownOutlineMedium } from './icons.js'
import { applyMultiSelect } from './multi-select-state.js'

export interface DropdownOption {
  readonly value: string
  readonly label: string
  readonly count?: number
}

export function optionLabelText(option: DropdownOption): string {
  return option.count === undefined
    ? option.label
    : `${option.label}（${option.count} 条）`
}

function activeRowClass(base: string, active: boolean): string {
  return active ? `${base} is-active` : base
}

function countBadgeOf(count: number | undefined): ReactNode {
  return count === undefined ? null : (
    <span className="dswf-select-row-count">{count} 条</span>
  )
}

interface TriggerButtonProps {
  readonly leading?: string
  readonly display: string
  readonly open: boolean
  readonly buttonRef: RefObject<HTMLButtonElement>
  readonly onToggle: () => void
  readonly onArrowKey: (event: KeyboardEvent) => void
}

function TriggerButton({
  leading,
  display,
  open,
  buttonRef,
  onToggle,
  onArrowKey,
}: TriggerButtonProps): ReactNode {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={
        leading === undefined
          ? 'dswf-select-btn'
          : 'dswf-select-btn has-leading'
      }
      aria-haspopup="listbox"
      aria-expanded={open}
      onClick={onToggle}
      onKeyDown={onArrowKey}
    >
      {leading === undefined ? null : (
        <span className="dswf-select-leading">{leading}</span>
      )}
      <span className="dswf-select-value">{display}</span>
      <IconChevronDownOutlineMedium className="dswf-select-chevron" />
    </button>
  )
}

interface DropdownChrome {
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  readonly activeIndex: number
  readonly setActiveIndex: (next: number) => void
  readonly rootRef: RefObject<HTMLDivElement>
  readonly listRef: RefObject<HTMLDivElement>
  close: () => void
  onRootBlur: (event: FocusEvent) => void
}

function useDropdownChrome(): DropdownChrome {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useDismissOnOutsidePointer(rootRef, open, setOpen)
  const onRootBlur = (event: FocusEvent): void => {
    if (!open) return
    if (rootRef.current?.contains(event.relatedTarget as Node | null)) return
    setOpen(false)
  }
  return {
    open,
    setOpen,
    activeIndex,
    setActiveIndex,
    rootRef,
    listRef,
    close: () => setOpen(false),
    onRootBlur,
  }
}

interface RefocusClose {
  readonly buttonRef: RefObject<HTMLButtonElement>
  readonly chrome: DropdownChrome
}

function useChromeWithRefocusClose({
  buttonRef,
  chrome,
}: RefocusClose): DropdownChrome {
  chrome.close = (): void => {
    chrome.setOpen(false)
    buttonRef.current?.focus()
  }
  return chrome
}

function useListKeys(
  chrome: DropdownChrome,
  optionCount: number,
  activate: (index: number) => void,
): (event: KeyboardEvent) => void {
  return (event) => {
    const { activeIndex, setActiveIndex, close } = chrome
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex(Math.min(optionCount - 1, activeIndex + 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(Math.max(0, activeIndex - 1))
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate(activeIndex)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }
}

interface TriggerToggleProps {
  readonly chrome: DropdownChrome
  readonly optionCount: number
  readonly focusIndexOnOpen: number
}

function useTriggerToggle({
  chrome,
  optionCount,
  focusIndexOnOpen,
}: TriggerToggleProps): {
  readonly onToggle: () => void
  readonly onArrowKey: (event: KeyboardEvent) => void
} {
  const onToggle = (): void => {
    if (chrome.open) {
      chrome.close()
      return
    }
    if (optionCount === 0) return
    chrome.setActiveIndex(focusIndexOnOpen)
    chrome.setOpen(true)
    requestAnimationFrame(() => chrome.listRef.current?.focus())
  }
  const onArrowKey = (event: KeyboardEvent): void => {
    if (chrome.open) return
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    onToggle()
  }
  return { onToggle, onArrowKey }
}

function rootClassOf(wide: boolean, className: string | undefined): string {
  const base = wide ? 'dswf-select is-wide' : 'dswf-select'
  return className === undefined ? base : `${base} ${className}`
}

export interface SelectDropdownProps {
  readonly options: readonly DropdownOption[]
  readonly selected: string | undefined
  readonly onSelect: (value: string) => void
  readonly leading?: string
  readonly placeholder?: string
  readonly className?: string
  readonly anchor?: string
  readonly wide?: boolean
}

export function SelectDropdown({
  options,
  selected,
  onSelect,
  leading,
  placeholder,
  className,
  anchor,
  wide = false,
}: SelectDropdownProps): ReactNode {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const chrome = useChromeWithRefocusClose({
    buttonRef,
    chrome: useDropdownChrome(),
  })
  const { onToggle, onArrowKey } = useTriggerToggle({
    chrome,
    optionCount: options.length,
    focusIndexOnOpen: Math.max(
      0,
      options.findIndex((o) => o.value === selected),
    ),
  })

  function activate(index: number): void {
    const option = options[index]
    if (option === undefined) return
    onSelect(option.value)
    chrome.close()
  }

  const onListKeyDown = useListKeys(chrome, options.length, activate)
  const selectedOption = options.find((o) => o.value === selected)
  const display =
    selectedOption === undefined
      ? (placeholder ?? '请选择')
      : optionLabelText(selectedOption)

  return (
    <div
      ref={chrome.rootRef}
      className={rootClassOf(wide, className)}
      data-dswf-select={anchor}
      onBlur={chrome.onRootBlur}
    >
      <TriggerButton
        leading={leading}
        display={display}
        open={chrome.open}
        buttonRef={buttonRef}
        onToggle={onToggle}
        onArrowKey={onArrowKey}
      />
      {chrome.open ? (
        <MenuSurface
          ref={chrome.listRef}
          role="listbox"
          tabIndex={-1}
          className="dswf-select-menu"
          onKeyDown={onListKeyDown}
        >
          {options.map((option, index) => {
            const isSelected = option.value === selected
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={activeRowClass(
                  'dswf-select-row',
                  index === chrome.activeIndex,
                )}
                data-dswf-selected={isSelected ? '' : undefined}
                onMouseEnter={() => chrome.setActiveIndex(index)}
                onClick={() => activate(index)}
              >
                <span className="dswf-select-row-label">{option.label}</span>
                {countBadgeOf(option.count)}
              </button>
            )
          })}
        </MenuSurface>
      ) : null}
    </div>
  )
}

export interface MultiSelectDropdownProps {
  readonly options: readonly DropdownOption[]
  readonly selected: readonly string[]
  readonly onSelectionChange: (values: readonly string[]) => void
  readonly allValue?: string
  readonly leading?: string
  readonly placeholder?: string
  readonly className?: string
  readonly anchor?: string
}

function multiDisplayOf(
  options: readonly DropdownOption[],
  selected: readonly string[],
  placeholder: string | undefined,
): string {
  if (selected.length === 0) return placeholder ?? '全部'
  if (selected.length > 1) return `已选 ${selected.length} 项`
  const only = selected[0]
  const option =
    only === undefined ? undefined : options.find((o) => o.value === only)
  return option === undefined ? (only ?? '') : optionLabelText(option)
}

export function MultiSelectDropdown({
  options,
  selected,
  onSelectionChange,
  allValue,
  leading,
  placeholder,
  className,
  anchor,
}: MultiSelectDropdownProps): ReactNode {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const chrome = useChromeWithRefocusClose({
    buttonRef,
    chrome: useDropdownChrome(),
  })
  const { onToggle, onArrowKey } = useTriggerToggle({
    chrome,
    optionCount: options.length,
    focusIndexOnOpen: 0,
  })

  function toggle(value: string): void {
    onSelectionChange(applyMultiSelect(selected, value, allValue))
  }

  function toggleByIndex(index: number): void {
    const option = options[index]
    if (option !== undefined) toggle(option.value)
  }

  const onListKeyDown = useListKeys(chrome, options.length, toggleByIndex)
  const display = multiDisplayOf(options, selected, placeholder)

  return (
    <div
      ref={chrome.rootRef}
      className={rootClassOf(false, className)}
      data-dswf-multiselect={anchor}
      onBlur={chrome.onRootBlur}
    >
      <TriggerButton
        leading={leading}
        display={display}
        open={chrome.open}
        buttonRef={buttonRef}
        onToggle={onToggle}
        onArrowKey={onArrowKey}
      />
      {chrome.open ? (
        <MenuSurface
          ref={chrome.listRef}
          role="listbox"
          aria-multiselectable="true"
          tabIndex={-1}
          className="dswf-select-menu"
          onKeyDown={onListKeyDown}
        >
          {options.map((option, index) => {
            const isSelected = selected.includes(option.value)
            return (
              <div
                key={option.value}
                className={activeRowClass(
                  'dswf-select-row',
                  index === chrome.activeIndex,
                )}
                data-dswf-selected={isSelected ? '' : undefined}
                onMouseEnter={() => chrome.setActiveIndex(index)}
                onClick={() => toggle(option.value)}
              >
                <span
                  className="dswf-select-row-check"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Checkbox
                    checked={isSelected}
                    onChange={() => toggle(option.value)}
                    label={option.label}
                  />
                </span>
                {countBadgeOf(option.count)}
              </div>
            )
          })}
        </MenuSurface>
      ) : null}
    </div>
  )
}
