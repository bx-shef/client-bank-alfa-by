import { defineComponent, h } from 'vue'

/** Заглушка `B24Modal` (#798): рисует тело и подвал рядом, пока `open` истинно, — без телепорта. */
export const ModalStub = defineComponent({
  name: 'B24Modal',
  props: { open: { type: Boolean, default: false }, title: { type: String, default: '' } },
  emits: ['update:open'],
  setup(props, { slots }) {
    return () => props.open
      ? h('div', { 'data-testid': 'modal-stub' }, [h('p', props.title), slots.body?.(), slots.footer?.()])
      : null
  }
})
