'use strict';
(() => {
  const profiles = createLocalProfiles('cuereport');
  const localWork = document.createElement('details');
  localWork.className = 'local-work';
  localWork.innerHTML = `
    <summary>Local work</summary>
    <div class="profile-tools">
      <button type="button" id="save-work" class="btn" hidden>Save work</button>
      <button type="button" class="btn" id="close-saved-work" hidden>Close saved work</button>
    </div>
    <section class="stack" aria-labelledby="saved-work-heading">
      <h2 id="saved-work-heading">Saved work on this device</h2>
      <p id="profile-identity" hidden></p>
      <ul id="saved-work-list" hidden></ul>
      <p id="saved-work-status" role="status" tabindex="-1"></p>
      <button type="button" class="btn" id="delete-all-work" hidden>Delete all saved work</button>
    </section>`;
  document.getElementById('settings-local-tools').append(localWork);
  const saveDialog = document.createElement('dialog');
  saveDialog.className = 'product-save-dialog';
  saveDialog.setAttribute('aria-labelledby', 'save-work-heading');
  saveDialog.innerHTML = `
    <form id="save-work-form">
      <h2 id="save-work-heading">Save work</h2>
      <label for="save-work-name">Name</label>
      <input id="save-work-name" maxlength="80" required>
      <p>Saved on this device as plain text.</p>
      <p id="save-work-error" role="alert"></p>
      <button class="btn primary" type="submit">Save</button>
      <button class="btn" id="save-work-close" type="button">Cancel</button>
    </form>`;
  document.body.append(saveDialog);

  const $ = id => document.getElementById(id);
  let adapter;
  let identity = null;
  function renderSaved() {
    const records = $('saved-work-list');
    records.replaceChildren();
    $('profile-identity').hidden = !identity;
    $('profile-identity').textContent = identity?.name || '';
    $('delete-all-work').hidden = !identity;
    records.hidden = !identity;
    if (!identity) {
      $('saved-work-status').textContent = 'No saved work is open.';
      return;
    }
    try {
      const entries = profiles.list();
      $('saved-work-status').textContent = entries.length ? `${entries.length} of 10 entries.` : 'No saved work.';
      for (const record of entries) {
        const row = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = record.name;
        const restore = document.createElement('button');
        restore.type = 'button';
        restore.textContent = 'Restore';
        restore.setAttribute('aria-label', 'Restore ' + record.name);
        restore.onclick = () => {
          try { adapter.restore(record.value); }
          catch (error) { $('saved-work-status').textContent = error.message; }
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', 'Delete ' + record.name);
        remove.onclick = async () => {
          try { await profiles.remove(record.id); renderSaved(); $('saved-work-status').focus(); }
          catch (error) { $('saved-work-status').textContent = error.message; }
        };
        row.append(title, restore, remove);
        records.append(row);
      }
    } catch (error) {
      $('saved-work-status').textContent = error.message;
    }
  }

  $('save-work').onclick = () => {
    if (!profiles.current()) return;
    $('save-work-error').textContent = '';
    $('save-work-name').value = '';
    saveDialog.showModal();
    $('save-work-name').focus();
  };
  $('save-work-close').onclick = () => saveDialog.close();
  saveDialog.addEventListener('close', () => {
    if (!$('save-work').hidden && !$('settings').hidden) $('save-work').focus();
  });
  $('save-work-form').onsubmit = async event => {
    event.preventDefault();
    const submit = event.target.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await profiles.save($('save-work-name').value, adapter.capture());
      saveDialog.close();
      renderSaved();
    } catch (error) {
      if (saveDialog.open) $('save-work-error').textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  $('delete-all-work').onclick = async () => {
    if (!confirm('Delete all saved work on this profile? This cannot be undone.')) return;
    try { await profiles.clear(); renderSaved(); }
    catch (error) { $('saved-work-status').textContent = error.message; }
  };
  $('close-saved-work').onclick = () => {
    profiles.logout();
    localWork.querySelector('summary').focus();
  };
  profiles.subscribe(next => {
    const previous = identity;
    identity = next;
    if (previous?.id !== next?.id || !next) adapter?.reset();
    if (saveDialog.open) saveDialog.close();
    $('save-work').hidden = !next;
    $('close-saved-work').hidden = !next;
    renderSaved();
  });
  addEventListener('cuereport-private-reset', () => {
    profiles.cancel();
    if (saveDialog.open) saveDialog.close();
  });
  window.ProductSurface = {
    profiles,
    configure(value) { adapter = value; },
    reset(options) { adapter?.reset(options); },
    restore(value, options) { adapter?.restore(value, options); },
    showSaved() {
      localWork.open = true;
      renderSaved();
    }
  };
  renderSaved();
})();
