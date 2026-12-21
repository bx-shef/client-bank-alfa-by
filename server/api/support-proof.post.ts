import { consumeSupportProof } from '../queue/connection'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  if (getHeader(event, 'content-length') !== '64') throw createError({ statusCode: 400 })
  const digest = await readRawBody(event)
  if (!digest || !await consumeSupportProof(digest)) throw createError({ statusCode: 403 })
  return sendNoContent(event, 204)
})
