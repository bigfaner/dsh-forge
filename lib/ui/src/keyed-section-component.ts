import type { ComponentType } from 'react'
import { KEYED_SECTION_M2_KNOWLEDGE_DIR_SLOT } from './keyed-sections.js'

export { KEYED_SECTION_M2_KNOWLEDGE_DIR_SLOT }

export const KEYED_SHADOW_PRIORITY = -10

export const DEFAULT_KEYED_SECTION_LOG_PREFIX = '[dsh-forge/project]'

export type KeyedSectionComponent = ComponentType<never>

export interface KeyedSectionChildDeclaration {
  readonly kind?: string
  readonly scope?: string
}

export interface KeyedSectionRegistration<
  O extends object = Record<never, never>,
> {
  readonly slot: string
  readonly key?: string
  readonly id?: string
  readonly order?: number
  readonly label?: string | (() => string)
  readonly locale?: string
  readonly priority?: number
  readonly inject?: () => O
  readonly children?: Readonly<Record<string, KeyedSectionChildDeclaration>>
  readonly component: KeyedSectionComponent
}

export interface KeyedSectionRegisterOptions<
  O extends object = Record<never, never>,
> {
  name: string
  key?: string
  id?: string
  order?: number
  label?: string | (() => string)
  locale?: string
  priority?: number
  inject?: () => O
  children?: Readonly<Record<string, KeyedSectionChildDeclaration>>
}

export interface SlotEntryProjection {
  readonly options?: Pick<KeyedSectionRegisterOptions, 'key' | 'priority'>
}

export interface SectionSlotsFace {
  inject?(
    key: string,
    callback: () => (() => void) | undefined,
  ): (() => void) | undefined
  register?(
    options: KeyedSectionRegisterOptions,
    component: KeyedSectionComponent,
  ): (() => void) | undefined
  entries?(slot: string): readonly SlotEntryProjection[]
  subscribe?(slot: string, listener: () => void): (() => void) | undefined
}

export interface KeyedSectionFaceOptions {
  readonly logPrefix?: string
  readonly shadowPriority?: number
  readonly injectReturnsSettled?: boolean
}

export interface ProjectSectionHostFace {
  readonly slot: string
  whileServed(
    namespaces: readonly string[],
    register: (served: ReadonlySet<string>) => () => void,
  ): () => void
}

export function safeRegisterSection<O extends object>(
  slots: SectionSlotsFace,
  options: KeyedSectionRegisterOptions<O>,
  component: KeyedSectionComponent,
  logPrefix: string = DEFAULT_KEYED_SECTION_LOG_PREFIX,
): (() => void) | undefined {
  if (typeof slots.register !== 'function') return undefined
  try {
    return slots.register(options, component)
  } catch (error) {
    console.error(
      `${logPrefix} keyed section registration failed——降级不注册`,
      error,
    )
    return undefined
  }
}

export function registerKeyedSection<O extends object>(
  slots: SectionSlotsFace | undefined,
  registration: KeyedSectionRegistration<O>,
  faceOptions: KeyedSectionFaceOptions = {},
): (() => void) | undefined {
  const {
    logPrefix = DEFAULT_KEYED_SECTION_LOG_PREFIX,
    shadowPriority,
    injectReturnsSettled = false,
  } = faceOptions
  const inject = slots?.inject
  if (slots === undefined || typeof inject !== 'function') {
    console.warn(
      `${logPrefix} ctx.slots.inject absent; keyed section not mounted`,
    )
    return undefined
  }
  const {
    slot,
    key,
    id,
    order,
    label,
    locale,
    priority,
    inject: face,
    children,
    component,
  } = registration
  const options: KeyedSectionRegisterOptions<O> = { name: slot }
  if (key !== undefined) options.key = key
  if (id !== undefined) options.id = id
  if (order !== undefined) options.order = order
  if (label !== undefined) options.label = label
  if (locale !== undefined) options.locale = locale
  if (priority !== undefined) options.priority = priority
  else if (shadowPriority !== undefined) options.priority = shadowPriority
  if (face !== undefined) options.inject = face
  if (children !== undefined) options.children = children
  if (!injectReturnsSettled) {
    return inject.call(slots, slot, () =>
      safeRegisterSection(slots, options, component, logPrefix),
    )
  }
  let installed: (() => void) | undefined
  let settled = false
  const disposer = inject.call(slots, slot, () => {
    installed = safeRegisterSection(slots, options, component, logPrefix)
    settled = true
    return installed
  })
  return settled ? installed : disposer
}
