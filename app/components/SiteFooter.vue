<template>
  <footer class="site-footer">
    <div class="wrap">
      <div class="columns">
        <div>
          <h3>Разработчик</h3>
          <p>ООО «БэИксШефБай»</p>
          <p>УНП 194058497</p>
          <p>220045, г. Минск, пр-т Дзержинского, 127-488</p>
        </div>
        <div>
          <h3>Контакты</h3>
          <p><a href="mailto:offer@bx-shef.by">offer@bx-shef.by</a></p>
          <p><a href="tel:+375297360126">+375&nbsp;29&nbsp;736-01-26</a></p>
          <p><a href="https://offer.bx-shef.by/">offer.bx-shef.by</a> — все решения разработчика</p>
          <p>
            <a href="https://offer.bx-shef.by/legal/">Реквизиты</a> ·
            <a href="https://license.bx-shef.by/privacy">Политика конфиденциальности</a> ·
            <a href="https://license.bx-shef.by/cookies">Политика cookie</a> ·
            <button
              type="button"
              data-cookie-settings
            >
              Настроить cookie
            </button>
          </p>
        </div>
        <div>
          <h3>Сайт</h3>
          <p>
            <a href="https://cowork.bx-shef.by/toolsai">shef.toolsai — свой AI в коробке →</a> ·
            <a href="/changelog.txt">Что нового</a> ·
            <a href="/index.md">Markdown-версия</a> ·
            <a href="/llms.txt">llms.txt</a>
          </p>
          <p>
            <a href="https://license.bx-shef.by/eula/shef.bankimport">Лицензионное соглашение</a> ·
            <a href="https://license.bx-shef.by/offer/shef.bankimport">Публичная оферта</a> ·
            <a href="/THIRD_PARTY_NOTICES.txt">Лицензии сторонних компонентов</a>
          </p>
        </div>
      </div>
      <p class="legal">
        ООО «БэИксШефБай» — партнёр «Битрикс24». Программы разработаны партнёром и не являются продуктами компании «1С-Битрикс».
        «Битрикс24» и «1С-Битрикс» — товарные знаки их правообладателя.
        © <span data-testid="footer-year">{{ new Date().getFullYear() }}</span> ООО «БэИксШефБай»
      </p>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  background: var(--tai-bg);
  color: var(--tai-text-3);
  border-top: 1px solid var(--tai-border);
  padding: 40px 0;
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.wrap { max-width: 1160px; margin: auto; padding: 0 20px; }
.columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
  gap: 12px 32px;
}
h3 { margin: 0 0 4px; color: var(--tai-text); font-size: 14px; font-weight: 700; }
a, button {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-height: 44px;
  padding: 0 4px;
  color: var(--tai-accent);
  text-decoration: underline;
  cursor: pointer;
}
.legal { border-top: 1px solid var(--tai-border); padding-top: 12px; margin-top: 16px; }
</style>
