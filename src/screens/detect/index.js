// Temporary until its task builds it.
export default function (root, { params }) {
  root.textContent = 'detect ' + JSON.stringify(params);
  return { destroy() {} };
}
