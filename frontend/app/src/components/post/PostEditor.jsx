import { createSignal, onCleanup, Show } from 'solid-js';
import { api } from '../../api';
import { errorText } from '../../utils/errors';
import { imageAltIsValid } from '../../utils/imageAlt';
import { IMAGE_ACCEPT, postImageError } from '../../utils/images';
import { countPostCharacters, POST_CHARACTER_LIMIT, postContentIsValid, postWarningIsValid } from '../../utils/postContent';
import { getImageUrl } from '../../utils/urls';
import { WarningField } from '../ContentNotice';
import Icon from '../Icon';
import ImageAltField from '../ImageAltField';
import MentionField from '../MentionField';

export default function PostEditor(props) {
  const [content, setContent] = createSignal(props.post.content);
  const [warning, setWarning] = createSignal(props.post.content_warning || '');
  const [imageAlt, setImageAlt] = createSignal(props.post.image_alt || '');
  const [file, setFile] = createSignal(null);
  const [preview, setPreview] = createSignal(null);
  const [removed, setRemoved] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal('');
  let input;
  const clearPreview = () => { if (preview()) URL.revokeObjectURL(preview()); setPreview(null); };
  onCleanup(clearPreview);
  const hasImage = () => Boolean(file()) || (Boolean(props.post.image_url) && !removed());
  const ready = () => postContentIsValid(content().trim()) && imageAltIsValid(imageAlt()) && postWarningIsValid(warning());

  const choose = (event) => {
    const next = event.currentTarget.files?.[0];
    if (!next) return;
    const problem = postImageError(next);
    setError(problem);
    if (problem) { event.currentTarget.value = ''; return; }
    clearPreview();
    setPreview(URL.createObjectURL(next));
    setFile(next);
    setRemoved(false);
    setImageAlt('');
  };

  const removeImage = () => {
    clearPreview();
    setFile(null);
    setImageAlt('');
    setRemoved(true);
    input.value = '';
  };

  const save = async () => {
    if (!ready() || saving()) return;
    setSaving(true);
    setError('');
    try {
      let imageUrl = removed() ? null : props.post.image_url;
      if (file()) imageUrl = (await api.uploadPostImage(file())).image_url;
      props.onSaved(await api.updatePost(props.post.id, content().trim(), imageUrl, imageUrl ? imageAlt().trim() : '', warning().trim()));
    } catch (requestError) {
      setError(errorText(requestError, 'Postarea nu a putut fi actualizată.', { 403: 'Contul tău nu poate edita postări acum.' }));
      setSaving(false);
    }
  };

  return (
    <div class="post-editor">
      <MentionField id={`edit-post-${props.post.id}`} label="Editează conținutul postării" rows={4} value={content()} disabled={saving()} onInput={setContent} ref={(element) => queueMicrotask(() => element.focus({ preventScroll: true }))} />
      <div class={`character-count ${countPostCharacters(content()) > POST_CHARACTER_LIMIT ? 'is-over' : ''}`}>{countPostCharacters(content())}/{POST_CHARACTER_LIMIT}</div>
      <WarningField id={`edit-warning-${props.post.id}`} value={warning()} onInput={setWarning} disabled={saving()} />
      <Show when={hasImage()}>
        <div class="post-editor-preview">
          <img src={preview() || getImageUrl(props.post.image_url)} alt={imageAlt().trim() || 'Previzualizarea imaginii postării'} />
          <button type="button" class="media-remove" onClick={removeImage} disabled={saving()} aria-label="Elimină imaginea"><Icon name="close" size={18} /></button>
        </div>
        <ImageAltField id={`edit-image-alt-${props.post.id}`} value={imageAlt()} onInput={setImageAlt} disabled={saving()} />
      </Show>
      <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
      <div class="editor-actions">
        <input ref={input} class="sr-only" type="file" id={`edit-image-${props.post.id}`} accept={IMAGE_ACCEPT} onChange={choose} disabled={saving()} />
        <label for={`edit-image-${props.post.id}`} class="btn btn-ghost"><Icon name="image" size={18} />{hasImage() ? 'Schimbă imaginea' : 'Adaugă imagine'}</label>
        <button type="button" class="btn btn-secondary" onClick={() => props.onCancel()} disabled={saving()}>Anulează</button>
        <button type="button" class="btn btn-primary" onClick={save} disabled={saving() || !ready()}>{saving() ? 'Se salvează…' : 'Salvează'}</button>
      </div>
    </div>
  );
}
