// Página de placas de teste: sem código embutido no HTML, para a política de segurança (CSP) valer.
document.querySelector('[data-enviar]')?.addEventListener('change', (e) => e.target.form.submit());
document.querySelector('[data-imprimir]')?.addEventListener('click', () => print());
