// Temporary until its task builds it.
export default function (root, { params }) {
  root.textContent = 'scene ' + JSON.stringify(params);
  return { destroy() {} };
}
