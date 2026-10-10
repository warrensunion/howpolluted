// Temporary until its task builds it.
export default function (root, { params }) {
  root.textContent = 'globe ' + JSON.stringify(params);
  return { destroy() {} };
}
