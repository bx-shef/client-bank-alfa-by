import { defineComponent, h } from 'vue'

/**
 * Заглушка `B24Popover` (#798): настоящая всплывашка телепортирует содержимое в `body` и открывается
 * своим триггером. Тестам важно, ЧТО показывается при открытии и что делают кнопки, поэтому
 * содержимое рисуется рядом с триггером, пока `open` истинно, а клик по триггеру — как у
 * настоящего — просит открыться через `update:open`.
 */
export const PopoverStub = defineComponent({
  name: 'B24Popover',
  props: { open: { type: Boolean, default: false } },
  emits: ['update:open'],
  setup(props, { slots }) {
    return () => h('div', { 'data-testid': 'popover-stub' }, [
      slots.default?.(),
      props.open ? h('div', { 'data-popover-content': '' }, slots.content?.()) : null
    ])
  }
})
