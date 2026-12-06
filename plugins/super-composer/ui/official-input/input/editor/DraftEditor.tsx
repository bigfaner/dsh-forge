// PROVENANCE: 复制自官方 dsh 源码 ui-conversation/src/client/input/editor/DraftEditor.tsx @ deepseek-harness f059f01ce367748392d8f665c0705fb4302a626b（0.2.0-rc.2，2026-10-22）；升级需人工 re-copy，漂移自担。
/** Stateless text-area presentation over the InputBar's borrowed editor. */
import type {
  CSSProperties,
  KeyboardEventHandler,
  ReactNode,
  RefObject,
} from 'react'
import type { LexicalEditor } from 'lexical'
import clsx from 'clsx'
import type { InputState } from '../../contract/input.js'
import { ComposerContentEditable } from './ComposerContentEditable.js'
import { DecoratorPortals } from './DecoratorPortals.js'

/** Text-area values and the scrollport reference retained by InputBar. */
export interface DraftEditorProps {
  readonly classNames: Readonly<Record<string, string>>
  readonly editor: LexicalEditor | null
  readonly scrollRef: RefObject<HTMLDivElement>
  readonly editable: boolean
  readonly editorDisabled: boolean
  readonly phase: InputState['phase'] | 'inert'
  readonly placeholderText: string
  readonly ariaLabel: string
  readonly workspaceTrigger: boolean
  readonly workspacePickerOpen: boolean
  readonly onWorkspaceKeyDown: KeyboardEventHandler<HTMLDivElement>
  readonly hint: string | null
  readonly showPlaceholder: boolean
}

/**
 * Render the existing scrollport, editable surface, placeholder, and chip portals.
 * @param props - borrowed editor and presentation values; this component owns no Hooks.
 * @returns the existing text-area DOM without an additional wrapper.
 */
export function DraftEditor({
  classNames: css,
  editor,
  scrollRef,
  editable,
  editorDisabled,
  phase,
  placeholderText,
  ariaLabel,
  workspaceTrigger,
  workspacePickerOpen,
  onWorkspaceKeyDown,
  hint,
  showPlaceholder,
}: DraftEditorProps): ReactNode {
  return (
    <div ref={scrollRef} className={css.scroll} data-input-scroll>
      <div className={css.grow}>
        <ComposerContentEditable
          editor={workspaceTrigger ? null : editor}
          editable={editable}
          className={clsx(css.input, editorDisabled && css.inputDisabled)}
          data-phase={phase}
          aria-disabled={editorDisabled || undefined}
          data-placeholder={placeholderText}
          // The placeholder was the textarea's accessible name; a div's
          // data attribute is not, so the label restores it.
          aria-label={ariaLabel}
          aria-haspopup={workspaceTrigger ? 'menu' : undefined}
          aria-expanded={workspaceTrigger ? workspacePickerOpen : undefined}
          tabIndex={workspaceTrigger ? 0 : undefined}
          onKeyDown={workspaceTrigger ? onWorkspaceKeyDown : undefined}
          style={
            hint === null
              ? undefined
              : ({
                  '--dsh-composer-hint': JSON.stringify(hint),
                } as CSSProperties)
          }
        />
        {showPlaceholder && (
          <div
            aria-hidden
            className={css.placeholder}
            data-composer-placeholder
          >
            {placeholderText}
          </div>
        )}
        <DecoratorPortals editor={workspaceTrigger ? null : editor} />
      </div>
    </div>
  )
}
