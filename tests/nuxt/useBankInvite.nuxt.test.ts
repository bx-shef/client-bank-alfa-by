import { expect, it, vi } from 'vitest'
import { useBankInvite } from '~/composables/useBankInvite'

const make = vi.hoisted(() => vi.fn())
vi.mock('~/composables/useFrameAuth', () => ({ frameAuth: () => ({ domain: 'example.test' }) }))
vi.mock('~/composables/useB24', () => ({
  useB24: () => ({
    init: async () => {},
    get: () => ({
      dialog: { selectUser: async () => ({ id: 17, name: '' }) },
      actions: { v2: { call: { make } } }
    })
  })
}))

it('запрашивает имя сотрудника, если диалог вернул только его номер', async () => {
  make.mockResolvedValueOnce({ isSuccess: true, getData: () => ({ result: [{ ID: '17', NAME: 'Анна', LAST_NAME: 'Петрова' }] }) })
  expect(await useBankInvite().pickUser()).toEqual({ id: '17', name: 'Анна Петрова' })
  expect(make).toHaveBeenCalledWith({ method: 'user.get', params: { filter: { ID: 17, ACTIVE: true } } })
})

it('не берёт имя другого пользователя и не отправляет приглашение вслепую', async () => {
  make.mockResolvedValueOnce({ isSuccess: true, getData: () => ({ result: [{ ID: '71', NAME: 'Иван' }] }) })
  const invite = useBankInvite()
  const user = await invite.pickUser()
  expect(user).toEqual({ id: '17', name: '' })
  expect(await invite.send('alfa-by', user!)).toBe(false)
  expect(invite.error.value).toContain('Выберите сотрудника заново')
})
