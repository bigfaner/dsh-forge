export interface ProjectFilterStore {
  read(projectId: string | null, key: string): string | null
  write(projectId: string | null, key: string, value: string): void
}

export function createProjectFilterStore(): ProjectFilterStore {
  const slots = new Map<string, string>()
  return {
    read(projectId, key): string | null {
      return slots.get(`${projectId ?? ''}#${key}`) ?? null
    },
    write(projectId, key, value): void {
      slots.set(`${projectId ?? ''}#${key}`, value)
    },
  }
}
