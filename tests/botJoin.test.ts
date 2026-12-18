import { expect, it, vi } from 'vitest'
import { handleBotJoin } from '../server/utils/botJoin'
import { parseBracketForm } from '../app/utils/b24Events'

const payload = parseBracketForm('event=ONIMBOTV2JOINCHAT&auth[member_id]=portal&auth[application_token]=secret&data[bot][code]=cba_statement_bot&data[bot][id]=15&data[dialogId]=chat71&data[bot][auth][access_token]=ignored')

function setup() {
  const call = vi.fn(async () => ({ result: { id: 8 } }))
  return {
    call,
    token: vi.fn(async () => 'secret'),
    claim: vi.fn(async () => 1),
    portal: vi.fn(async () => call),
    resolve: vi.fn(async () => '15')
  }
}

it('представляется в чате по приглашению, не повторяет сообщение и не использует вложенный токен', async () => {
  const deps = setup()
  expect(await handleBotJoin(payload, deps)).toBe(200)
  deps.claim.mockResolvedValue(2)
  await handleBotJoin(payload, deps)
  expect(deps.call).toHaveBeenCalledOnce()
  expect(deps.call).toHaveBeenCalledWith('imbot.v2.Chat.Message.send', {
    botId: 15, dialogId: 'chat71', fields: { message: expect.stringContaining('Команд нет'), urlPreview: false }
  })
  expect(deps.portal).toHaveBeenCalledWith('portal')
})

it('отклоняет неподлинные события и чужого бота, игнорирует сообщения', async () => {
  const deps = setup()
  expect(await handleBotJoin({ ...payload, event: 'ONIMBOTV2MESSAGEADD' }, deps)).toBe(200)
  expect(deps.token).not.toHaveBeenCalled()
  deps.token.mockResolvedValueOnce('wrong')
  expect(await handleBotJoin(payload, deps)).toBe(403)
  expect(deps.claim).not.toHaveBeenCalled()
  deps.resolve.mockResolvedValueOnce('16')
  expect(await handleBotJoin(payload, deps)).toBe(403)
  expect(deps.call).not.toHaveBeenCalled()
})
