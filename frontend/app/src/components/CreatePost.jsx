import { createSignal, lazy, onCleanup, onMount, Show, Suspense } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { fulfillComposerFocus } from '../utils/composerFocus';
import { errorText } from '../utils/errors';
import { imageAltIsValid } from '../utils/imageAlt';
import { IMAGE_ACCEPT, postImageError } from '../utils/images';
import { displayName } from '../utils/people';
import { emptyPoll, pollPayload } from '../utils/polls';
import { countPostCharacters, POST_CHARACTER_LIMIT, postContentIsValid, postWarningIsValid } from '../utils/postContent';
import { POST_DRAFT_MAX_AGE_MS, readPostDraft, removePostDraft, storePostDraft } from '../utils/postDraft';
import Avatar from './Avatar';
import { WarningField } from './ContentNotice';
import Icon from './Icon';
import ImageAltField from './ImageAltField';
import MentionField from './MentionField';
import QuotedPost from './post/QuotedPost';

const ComposerPreview = lazy(() => import('./ComposerPreview'));
const PollFields = lazy(() => import('./post/PollFields'));

const DRAFT_COPY = {
  saved: 'Schiță salvată temporar în această filă.',
  'too-long': 'Schița se salvează din nou când textul și avertismentul respectă limitele afișate.',
  expired: 'Copia temporară a expirat. Modifică textul pentru a o salva din nou.',
  'clear-failed': 'Copia temporară nu a putut fi ștearsă. Verifică setările browserului și încearcă din nou.',
  unavailable: 'Salvarea temporară nu este disponibilă în acest browser.',
};

/** `quoted` turns this into a quote composer, which keeps no draft. */
export default function CreatePost(props) {
  const auth = useAuth();
  const prefix = props.quoted ? 'quote-post' : 'new-post';
  const keepsDraft = !props.quoted;
  const [content, setContent] = createSignal('');
  const [submitting, setSubmitting] = createSignal(false);
  const [imageFile, setImageFile] = createSignal(null);
  const [imagePreview, setImagePreview] = createSignal(null);
  const [imageAlt, setImageAlt] = createSignal('');
  const [contentWarning, setContentWarning] = createSignal('');
  const [showWarning, setShowWarning] = createSignal(false);
  const [poll, setPoll] = createSignal(null);
  const [focused, setFocused] = createSignal(Boolean(props.quoted));
  const [error, setError] = createSignal('');
  const [recoverableDraft, setRecoverableDraft] = createSignal(null);
  const [draftStatus, setDraftStatus] = createSignal('');
  const [showPreview, setShowPreview] = createSignal(false);
  const contentLength = () => countPostCharacters(content());
  const locked = () => Boolean(recoverableDraft()) || submitting();
  const expanded = () => focused() || Boolean(content() || imageFile() || poll() || contentWarning() || recoverableDraft());
  const ready = () => postContentIsValid(content()) && imageAltIsValid(imageAlt()) && postWarningIsValid(contentWarning()) && (!poll() || Boolean(pollPayload(poll())));
  let fileInput;
  let contentInput;
  let draftExpiryTimer;

  const clearDraftExpiryTimer = () => {
    if (draftExpiryTimer) window.clearTimeout(draftExpiryTimer);
    draftExpiryTimer = undefined;
  };

  const scheduleDraftExpiry = (savedAt) => {
    clearDraftExpiryTimer();
    const remaining = Math.max(0, savedAt + POST_DRAFT_MAX_AGE_MS - Date.now());
    draftExpiryTimer = window.setTimeout(() => {
      const removed = removePostDraft(auth.user()?.id);
      if (!removed) {
        setDraftStatus('unavailable');
        draftExpiryTimer = undefined;
        return;
      }
      setRecoverableDraft(null);
      setDraftStatus(content().trim() ? 'expired' : '');
      draftExpiryTimer = undefined;
    }, remaining);
  };

  const draftSavedTime = () => {
    const savedAt = recoverableDraft()?.savedAt;
    if (!savedAt) return '';
    return new Date(savedAt).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  };

  const focusComposer = () => {
    window.requestAnimationFrame(() => contentInput?.focus({ preventScroll: true }));
  };

  const persistDraft = (nextContent, warning) => {
    if (!keepsDraft) return;
    if (!nextContent.trim()) {
      const removed = removePostDraft(auth.user()?.id);
      if (removed) clearDraftExpiryTimer();
      setDraftStatus(removed ? '' : 'unavailable');
    } else if (!postContentIsValid(nextContent) || !postWarningIsValid(warning)) {
      const removed = removePostDraft(auth.user()?.id);
      if (removed) clearDraftExpiryTimer();
      setDraftStatus(removed ? 'too-long' : 'unavailable');
    } else {
      const savedAt = Date.now();
      const stored = storePostDraft(auth.user()?.id, nextContent, globalThis, savedAt, warning);
      setDraftStatus(stored ? 'saved' : 'unavailable');
      if (stored) scheduleDraftExpiry(savedAt);
    }
  };

  const handleContentInput = (value) => {
    setContent(value);
    persistDraft(value, contentWarning());
  };
  const handleWarningInput = (value) => {
    setContentWarning(value);
    persistDraft(content(), value);
  };

  const restoreDraft = () => {
    const draft = recoverableDraft();
    if (!draft) return;
    setContent(draft.content);
    setContentWarning(draft.content_warning || '');
    setRecoverableDraft(null);
    setDraftStatus('saved');
    scheduleDraftExpiry(draft.savedAt);
    focusComposer();
  };

  const discardDraft = () => {
    const removed = removePostDraft(auth.user()?.id);
    if (!removed) {
      setDraftStatus('clear-failed');
      return;
    }
    clearDraftExpiryTimer();
    setRecoverableDraft(null);
    setDraftStatus('');
    focusComposer();
  };

  const releasePreview = () => { if (imagePreview()) URL.revokeObjectURL(imagePreview()); };
  onCleanup(releasePreview);

  const clearImage = () => {
    releasePreview();
    setImageFile(null);
    setImagePreview(null);
    setImageAlt('');
    if (fileInput) fileInput.value = '';
  };

  const selectImage = (file) => {
    const problem = postImageError(file);
    clearImage();
    setError(problem);
    if (problem) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  // Pasted or dropped pictures follow the same path as the file button.
  const takeImageFrom = (event, transfer) => {
    const file = [...(transfer?.files || [])].find((item) => item.type.startsWith('image/'));
    if (!file || locked()) return;
    event.preventDefault();
    setFocused(true);
    selectImage(file);
  };

  const toggleWarning = () => {
    if (showWarning() || contentWarning()) {
      setShowWarning(false);
      if (contentWarning()) handleWarningInput('');
    } else {
      setShowWarning(true);
      window.setTimeout(() => document.getElementById(warningId)?.focus(), 80);
    }
  };
  const warningId = props.quoted ? 'quote-content-warning' : 'post-content-warning';

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!ready() || locked()) return;

    setSubmitting(true);
    setError('');
    try {
      const imageUrl = imageFile() ? (await api.uploadPostImage(imageFile())).image_url : null;
      const created = await api.createPost({
        content: content().trim(),
        imageUrl,
        imageAlt: imageUrl ? imageAlt().trim() : '',
        contentWarning: contentWarning().trim(),
        quotedPostId: props.quoted?.id,
        poll: pollPayload(poll()) || undefined,
      });
      const draftRemoved = !keepsDraft || removePostDraft(auth.user()?.id);
      if (draftRemoved) clearDraftExpiryTimer();
      setContent('');
      setContentWarning('');
      setShowWarning(false);
      setPoll(null);
      setShowPreview(false);
      setFocused(Boolean(props.quoted));
      setDraftStatus(draftRemoved ? '' : 'clear-failed');
      clearImage();
      await props.onPostCreated?.(created);
    } catch (requestError) {
      setError(errorText(requestError, 'Postarea nu a putut fi publicată. Încearcă din nou.', {
        403: props.quoted ? 'Postarea nu poate fi citată: autorul are cont privat sau contul tău este restricționat.' : 'Contul tău nu poate publica acum. Vezi Centrul de siguranță.',
        404: 'Postarea citată nu mai este disponibilă.',
      }));
    } finally {
      setSubmitting(false);
    }
  };

  onMount(() => {
    if (props.quoted) { focusComposer(); return; }
    const draft = readPostDraft(auth.user()?.id);
    setRecoverableDraft(draft);
    if (draft) scheduleDraftExpiry(draft.savedAt);
    window.requestAnimationFrame(() => fulfillComposerFocus(auth.user()?.id, draft ? document.getElementById('restore-post-draft') : contentInput));
  });

  onCleanup(clearDraftExpiryTimer);

  return (
    <section class={`composer ${props.quoted ? '' : 'surface'}`} aria-label={props.quoted ? 'Scrie o postare cu citat' : 'Creează o postare'}>
      <Show when={recoverableDraft()}>
        <aside class="composer-draft-recovery" aria-labelledby="composer-draft-title">
          <span class="composer-draft-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16H6V4Zm3 4h6m-6 4h6m-6 4h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </span>
          <div class="composer-draft-copy" role="status">
            <strong id="composer-draft-title">Am găsit o schiță nestrimisă</strong>
            <small>Salvată temporar la {draftSavedTime()}. Textul și avertismentul au fost păstrate în această filă.</small>
          </div>
          <div class="composer-draft-actions">
            <button type="button" class="btn btn-secondary" onClick={discardDraft}>Șterge</button>
            <button type="button" id="restore-post-draft" class="btn btn-primary" onClick={restoreDraft}>Restaurează</button>
          </div>
        </aside>
      </Show>

      <form onSubmit={handleSubmit} onPaste={(event) => takeImageFrom(event, event.clipboardData)} onDragOver={(event) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); }} onDrop={(event) => takeImageFrom(event, event.dataTransfer)}>
        <div class="composer-head">
          <Avatar user={auth.user()} />
          <div class="composer-body">
            <MentionField
              ref={(element) => { contentInput = element; }}
              id={`${prefix}-content`}
              class="composer-textarea"
              label="Conținutul postării"
              value={content()}
              onInput={handleContentInput}
              onFocus={() => setFocused(true)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing && !event.repeat) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              shortcuts="Control+Enter Meta+Enter"
              disabled={locked()}
              placeholder={props.quoted ? 'Adaugă perspectiva ta…' : `Ce vrei să împărtășești, ${displayName(auth.user()) || 'azi'}?`}
              describedBy={`${prefix}-count ${prefix}-draft-status ${prefix}-error`}
            />
            <Show when={imagePreview()}>
              <div class="composer-preview">
                <img src={imagePreview()} alt="Previzualizarea imaginii selectate" />
                <button type="button" class="media-remove" onClick={clearImage} disabled={submitting()} aria-label="Elimină imaginea"><Icon name="close" size={18} /></button>
              </div>
              <ImageAltField id={`${prefix}-image-alt`} value={imageAlt()} onInput={setImageAlt} disabled={submitting()} />
            </Show>
            <Suspense>
              <Show when={poll()}><PollFields poll={poll()} onChange={setPoll} disabled={submitting()} /></Show>
              <Show when={showWarning() || contentWarning()}><WarningField id={warningId} value={contentWarning()} onInput={handleWarningInput} disabled={locked()} open /></Show>
            </Suspense>
            <Show when={props.quoted}><QuotedPost post={props.quoted} preview /></Show>
          </div>
        </div>

        <Show when={expanded()}>
          <div class="composer-footer">
            <div class="composer-tools">
              <input ref={fileInput} class="sr-only" type="file" id={`${prefix}-image`} accept={IMAGE_ACCEPT} disabled={locked()}
                onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) selectImage(file); }} />
              <label class={`icon-button ${locked() ? 'is-disabled' : ''}`} for={`${prefix}-image`} title={imageFile() ? 'Schimbă imaginea' : 'Adaugă imagine'}><Icon name="image" /><span class="sr-only">{imageFile() ? 'Schimbă imaginea' : 'Adaugă imagine'}</span></label>
              <button type="button" class={`icon-button ${poll() ? 'is-active' : ''}`} aria-pressed={Boolean(poll())} aria-label="Sondaj" title="Sondaj" disabled={locked()} onClick={() => setPoll(poll() ? null : emptyPoll())}><Icon name="poll" /></button>
              <button type="button" class={`icon-button ${showWarning() || contentWarning() ? 'is-active' : ''}`} aria-pressed={Boolean(showWarning() || contentWarning())} aria-label="Avertisment de conținut" title="Avertisment de conținut" disabled={locked()} onClick={toggleWarning}><Icon name="warning" /></button>
              <button type="button" class={`icon-button ${showPreview() ? 'is-active' : ''}`} aria-expanded={showPreview()} aria-controls={`${prefix}-preview`} aria-label={showPreview() ? 'Închide previzualizarea' : 'Previzualizează postarea'} title="Previzualizare"
                disabled={locked() || (!showPreview() && !content().trim() && !imagePreview())} onClick={() => setShowPreview(!showPreview())}><Icon name="eye" /></button>
            </div>
            <span id={`${prefix}-count`} class={`character-count ${contentLength() > POST_CHARACTER_LIMIT ? 'is-over' : ''}`}>{contentLength()}/{POST_CHARACTER_LIMIT}</span>
            <button type="submit" class="btn btn-primary" disabled={locked() || !ready()} title="Ctrl / ⌘ + Enter">{submitting() ? 'Se publică…' : 'Publică'}</button>
          </div>
        </Show>

        <Show when={showPreview()}>
          <div id={`${prefix}-preview`}>
            <Suspense fallback={<p class="comments-status" role="status">Se încarcă previzualizarea…</p>}>
              <ComposerPreview content={content()} image={imagePreview()} imageAlt={imageAlt()} contentWarning={contentWarning()} user={auth.user()} />
            </Suspense>
          </div>
        </Show>
        <Show when={error()}><p id={`${prefix}-error`} class="composer-message" role="alert">{error()}</p></Show>
        <Show when={draftStatus()}>
          <p id={`${prefix}-draft-status`} class={`composer-draft-status is-${draftStatus()}`} role="status">
            <Icon name={draftStatus() === 'saved' ? 'check' : 'warning'} size={15} />
            <span>{draftStatus() === 'saved' && (imageFile() || poll()) ? 'Text salvat temporar; imaginea și sondajul nu sunt incluse în schiță.' : DRAFT_COPY[draftStatus()]}</span>
          </p>
        </Show>
      </form>
    </section>
  );
}
