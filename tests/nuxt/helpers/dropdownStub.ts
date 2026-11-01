import { defineComponent, h } from 'vue'

/**
 * Заглушка `B24DropdownMenu` для тестов (#797). Настоящее меню рисует пункты только ОТКРЫТЫМ и
 * телепортирует их в `body`, а тестам строки важно не как меню открывается, а ЧТО в нём лежит и
 * что делает пункт. Поэтому пункты рисуются кнопками сразу, рядом с триггером, и клик зовёт тот
 * же `onSelect`, что и настоящее меню.
 */
interface StubItem { label: string, testid?: string, disabled?: boolean, onSelect?: () => void }

export const DropdownMenuStub = defineComponent({
  name: 'B24DropdownMenu',
  props: { items: { type: Array as () => StubItem[], default: () => [] } },
  setup(props, { slots }) {
    return () => h('div', { 'data-testid': 'dropdown-stub' }, [
      slots.default?.(),
      ...props.items.map(it => h('button', {
        'type': 'button',
        'data-testid': it.testid,
        'data-menu-item': '',
        'disabled': it.disabled || undefined,
        'onClick': () => it.onSelect?.()
      }, it.label))
    ])
  }
})
