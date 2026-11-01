import { defineComponent, h } from 'vue'

/**
 * Заглушка `B24Popover` (#798): настоящая всплывашка телепортирует содержимое в `body` и открывается
 * своим триггером. Тестам важно, ЧТО показывается при открытии и что делают кнопки, поэтому
 * содержимое рисуется рядом с триггером, пока `open` истинно; клик по триггеру шлёт
 * `update:open` с обратным значением — как настоящая всплывашка.
 */
export const PopoverStub = defineComponent({
  name: 'B24Popover',
  props: { open: { type: Boolean, default: false } },
  emits: ['update:open'],
  setup(props, { slots, emit }) {
    return () => h('div', { 'data-testid': 'popover-stub' }, [
      // Клик по триггеру просит открыть/закрыть — как у настоящей всплывашки.
      h('span', { 'data-popover-trigger': '', 'onClick': () => emit('update:open', !props.open) }, slots.default?.()),
      props.open ? h('div', { 'data-popover-content': '' }, slots.content?.()) : null
    ])
  }
})
