import { z } from 'zod'
import { profileLimits as limits } from '../src/domain/state.ts'

export const avatar = z.enum(['', '/0.webp', '/1.webp', '/2.webp'])
export const profile = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(limits.name)
    .regex(/^[^\r\n\[\]]+$/),
  avatar,
  title: z.string().max(limits.title),
  pronouns: z.string().max(limits.pronouns),
  description: z.string().max(limits.description),
  appearance: z.string().max(limits.appearance),
  personality: z.string().max(limits.personality),
  speechStyle: z.string().max(limits.speechStyle),
  backstory: z.string().max(limits.backstory),
  notes: z.string().max(limits.notes)
})
export const newProfile = profile
  .partial()
  .required({ name: true })
  .transform((p) => ({
    title: '',
    pronouns: '',
    appearance: '',
    avatar: '',
    description: '',
    personality: '',
    speechStyle: '',
    backstory: '',
    notes: '',
    ...p
  }))
