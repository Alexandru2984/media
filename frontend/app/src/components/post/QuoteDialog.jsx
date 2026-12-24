import CreatePost from '../CreatePost';
import Icon from '../Icon';
import Modal from '../Modal';

export default function QuoteDialog(props) {
  return (
    <Modal open onClose={props.onClose} class="surface report-dialog quote-dialog" label="Citează postarea">
      <div class="report-dialog-head">
        <h2>Citează postarea</h2>
        <button type="button" class="icon-button" onClick={() => props.onClose()} aria-label="Închide"><Icon name="close" /></button>
      </div>
      <CreatePost quoted={props.post} onPostCreated={props.onPosted} />
    </Modal>
  );
}
