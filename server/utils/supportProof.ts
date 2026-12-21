import { Redis } from 'ioredis'
import { redisUrl } from '../queue/connection'

// У BullMQ бесконечные повторы. Короткое отдельное соединение позволяет отменить
// зависшую команду вместе с подключением, не прерывая работу очередей.
export async function supportProof(digest: string, action: 'issue' | 'consume') {
  if (!/^[a-f0-9]{64}$/.test(digest)) return false
  const client = new Redis(redisUrl(), { lazyConnect: true, retryStrategy: () => null, maxRetriesPerRequest: 0 })
  const key = 'cooldown:support-proof:' + digest
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Support proof timeout')), 1500)
    })
    const command = action === 'issue'
      ? client.set(key, '1', 'EX', 45, 'NX').then(result => result === 'OK')
      : client.del(key).then(count => count === 1)
    return await Promise.race([command, deadline])
  } finally {
    clearTimeout(timer)
    client.disconnect()
  }
}
