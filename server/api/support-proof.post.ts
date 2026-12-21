import { supportProof } from '../utils/supportProof'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  if (getHeader(event, 'content-length') !== '64') throw createError({ statusCode: 400 })
  const digest = await readRawBody(event)
  const confirmed = await supportProof(digest || '', 'consume').catch(() => {
    throw createError({ statusCode: 503 })
  })
  if (!confirmed) throw createError({ statusCode: 403 })
  return sendNoContent(event, 204)
})
