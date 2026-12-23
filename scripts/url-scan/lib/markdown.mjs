export function escapeMarkdown(value) {
  return String(value ?? '')
    .replace(/[\r\n\u0000-\u001f\u007f]/g, ' ')
    .replace(/([\\`*_{}\[\]()#+.!|>~<>-])/g, '\\$1');
}
