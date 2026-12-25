/**
 * A wide button with a title, something short on the right, and an optional line and bar.
 *
 * @param {object} parts All plain text or markup that's already safe.
 */
export const pickHtml = ({ attributes, title, side = '', text = '', bar = 0 }) => `
  <button class="pick" ${attributes}>
    <strong>${title}<i>${side}</i></strong>
    ${text ? `<span>${text}</span>` : ''}
    ${bar ? `<span class="bar"><u style="width:${Math.round(bar * 100)}%"></u></span>` : ''}
  </button>`;

/** The `data-…` value of the button that was tapped, if it was one. */
export const tappedValue = (event, name) => event.target.closest('button')?.dataset[name];
