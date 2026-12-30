export const settingsSections = [{ id: 'configuration', label: 'Configuration' }];
function element(tagName, options = {}, ...children) { const node = document.createElement(tagName); for (const [name, value] of Object.entries(options)) { if (name === 'className') node.className = value; else if (name === 'text') node.textContent = value; else if (name === 'htmlFor') node.htmlFor = value; else node.setAttribute(name, value); } node.append(...children); return node; }
function message(error, fallback) { return error instanceof Error && error.message ? error.message : fallback; }
export function mountSettings({ sharedActions, section, primary, api, setDraft }) {
  if (section !== 'configuration') return;
  const controller = new AbortController(); let mounted = true; let secretConfigured = false;
  const greeting = element('input', { id: 'reference-mod-greeting', name: 'greeting', type: 'text', required: '', maxlength: '160', autocomplete: 'off' });
  const secret = element('input', { id: 'reference-mod-secret', name: 'secret', type: 'password', maxlength: '4096', autocomplete: 'new-password' });
  const secretHint = element('small', { className: 'settings-help' }); const clearSecret = element('input', { type: 'checkbox' });
  const clearSecretLabel = element('label', { className: 'field' }, clearSecret, document.createTextNode(' Clear the configured secret'));
  const feedback = element('p', { role: 'status', 'aria-live': 'polite' }); const save = element('button', { type: 'submit', className: 'primary', text: 'Save changes' });
  const discard = element('button', {type:'button', className:'secondary', text:'Discard'});
  const form = element('form', {}, element('label', { className: 'field', htmlFor: greeting.id }, document.createTextNode('Greeting'), greeting), element('label', { className: 'field', htmlFor: secret.id }, document.createTextNode('Example secret'), secret, secretHint), clearSecretLabel, feedback, ...(sharedActions === true ? [] : [element('div', { className: 'card-actions' }, discard, save)]));
  const panel = element('section', { className: 'setting-section', 'aria-labelledby': 'reference-mod-configuration-heading' }, element('h2', { id: 'reference-mod-configuration-heading', text: 'Tutor' }), element('p', { className: 'settings-description', text: 'Configure the greeting and an optional write-only example secret.' }), form);
  let baseline=null, working=false;
  function reset(){
    if(working || baseline===null || !mounted)return;
    greeting.value=baseline; secret.value=''; clearSecret.checked=false;
    showFeedback(''); setBusy(false);
  }
  function edited(){showFeedback('');setBusy(false);}
  function setBusy(busy) {
    working=busy;
    const dirty=baseline!==null && (greeting.value!==baseline || !!secret.value || !!clearSecret.checked);
    if(dirty && !busy && !feedback.textContent)showFeedback('Unsaved changes');
    discard.disabled=busy||!dirty;
    setDraft?.({dirty,busy,save:()=>submit(),discard:reset}); greeting.disabled = busy; secret.disabled = busy || clearSecret.checked; clearSecret.disabled = busy || !secretConfigured; save.disabled = busy || !dirty; save.textContent = busy ? 'Saving…' : 'Save changes'; }
  function setSecretHint() { secretHint.textContent = secretConfigured ? 'A secret is configured. Leave this blank to keep it, enter a replacement, or use the clear option below.' : 'No secret is configured. The value is write-only and is never returned to this page.'; secret.placeholder = secretConfigured ? 'Leave blank to keep the current secret' : 'Optional write-only value'; clearSecretLabel.hidden = !secretConfigured; clearSecret.disabled = !secretConfigured; }
  function showFeedback(text, error = false) { feedback.className = error ? 'settings-request-error' : 'settings-help'; feedback.setAttribute('role', error ? 'alert' : 'status'); feedback.textContent = text; }
  async function load() { setBusy(true); save.textContent = 'Loading…'; showFeedback('Loading configuration…'); try { const status = await api('/status', { signal: controller.signal }); if (!mounted) return; if (!status || status.ok !== true || typeof status.greeting !== 'string' || typeof status.secretConfigured !== 'boolean') throw new Error('The mod returned an invalid status response.'); baseline = greeting.value = status.greeting; secretConfigured = status.secretConfigured; setSecretHint(); showFeedback('Configuration loaded.'); } catch (error) { if (!mounted || controller.signal.aborted) return; showFeedback(message(error, 'Could not load the reference mod configuration.'), true); } finally { if (mounted) setBusy(false); } }
  function toggleClearSecret() { secret.disabled = clearSecret.checked; if (clearSecret.checked) secret.value = ''; edited(); }
  async function submit(event) { event?.preventDefault(); if (event && sharedActions === true) return false; if (!mounted || working || baseline===null || !form.reportValidity()) return false; setBusy(true); showFeedback('Saving configuration…'); const body = { greeting: greeting.value }; if (clearSecret.checked) body.secret = ''; else if (secret.value !== '') body.secret = secret.value; try { const status = await api('/configuration', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal }); if (!mounted) return; if (!status || status.ok !== true || typeof status.greeting !== 'string' || typeof status.secretConfigured !== 'boolean') throw new Error('The mod returned an invalid configuration response.'); baseline = greeting.value = status.greeting; secret.value = ''; secret.disabled = false; clearSecret.checked = false; secretConfigured = status.secretConfigured; setSecretHint(); showFeedback('Configuration saved.');return true; } catch (error) { if (!mounted || controller.signal.aborted) return; showFeedback(message(error, 'Could not save the reference mod configuration.'), true); return false; } finally { if (mounted) setBusy(false); } }
  discard.addEventListener('click',reset); greeting.addEventListener('input',edited); secret.addEventListener('input',edited);
  clearSecret.addEventListener('change', toggleClearSecret); form.addEventListener('submit', submit); primary.replace(panel); void load();
  return () => { mounted = false; setDraft?.(null); secret.value=''; controller.abort(); discard.removeEventListener('click',reset); greeting.removeEventListener('input',edited); secret.removeEventListener('input',edited); clearSecret.removeEventListener('change', toggleClearSecret); form.removeEventListener('submit', submit); panel.remove(); };
}
