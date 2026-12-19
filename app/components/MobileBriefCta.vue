<script setup lang="ts">
// Sticky-CTA для мобильных: главный призыв «Оставить заявку» всегда под пальцем.
// Скрываем кнопку у формы и в подвале, чтобы она не перекрывала ссылки.
const props = withDefaults(defineProps<{
  briefId?: string
  label?: string
  goal?: string
}>(), {
  briefId: 'brief',
  label: 'Оставить заявку на установку',
  goal: 'sticky_cta_click'
})

const show = ref(false)
const { reachGoal } = useMetrikaGoal()

let pastHero = false
const visibleSections = new Set<Element>()
let heroObs: IntersectionObserver | null = null
let briefObs: IntersectionObserver | null = null

function update() {
  show.value = pastHero && visibleSections.size === 0
}

onMounted(() => {
  // Guard for SSR/test environments (happy-dom) without IntersectionObserver.
  if (typeof IntersectionObserver === 'undefined') return

  const hero = document.getElementById('hero')
  const brief = document.getElementById(props.briefId)

  if (hero) {
    heroObs = new IntersectionObserver((entries) => {
      const e = entries[0]
      if (e) pastHero = !e.isIntersecting
      update()
    })
    heroObs.observe(hero)
  }

  if (brief) {
    briefObs = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visibleSections.add(entry.target)
        else visibleSections.delete(entry.target)
      }
      update()
    })
    briefObs.observe(brief)
    const footer = document.querySelector('footer.site-footer')
    if (footer) briefObs.observe(footer)
  }
})

onUnmounted(() => {
  heroObs?.disconnect()
  briefObs?.disconnect()
})
</script>

<template>
  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="opacity-0 translate-y-full"
    enter-to-class="opacity-100 translate-y-0"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="opacity-100 translate-y-0"
    leave-to-class="opacity-0 translate-y-full"
  >
    <div
      v-if="show"
      class="sm:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-(--tai-bg) via-(--tai-bg)/80 to-transparent"
    >
      <a
        :href="`#${props.briefId}`"
        class="flex items-center justify-center gap-2 w-full h-14 rounded-xl text-base font-semibold transition-all duration-200 active:brightness-95"
        style="background: var(--tai-surface); color: var(--tai-accent); border: 1px solid var(--tai-border-strong);"
        @click="reachGoal(props.goal)"
      >
        {{ props.label }}
      </a>
    </div>
  </Transition>
</template>
