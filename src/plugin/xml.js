// Small XML reader for WebDAV responses: plugins have no DOMParser.
// Prefixes are dropped, so <D:href> and <href> are both named "href".

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, name) => {
    if (name[0] === '#') {
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[name] || match;
  });
}

function parseAttributes(text) {
  const result = {};
  const pattern = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = pattern.exec(text))) {
    const value = match[2] === undefined ? match[3] : match[2];
    result[match[1].replace(/^.*:/, '')] = decode(value);
  }
  return result;
}

// Returns a root node { name, attributes, children, text }. Throws on malformed XML.
function parse(source) {
  const root = { name: '', attributes: {}, children: [], text: '' };
  const stack = [root];
  const pattern = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([^\s>/]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g;
  let match;
  while ((match = pattern.exec(source))) {
    const top = stack[stack.length - 1];
    if (match[1] !== undefined) {
      top.text += match[1];
    } else if (match[5] !== undefined) {
      top.text += decode(match[5]);
    } else if (match[3] !== undefined) {
      const name = match[3].replace(/^.*:/, '');
      if (match[2]) {
        if (stack.length < 2 || top.name !== name) throw new Error('XML: unexpected </' + name + '>');
        stack.pop();
        continue;
      }
      const node = { name, attributes: parseAttributes(match[4]), children: [], text: '' };
      top.children.push(node);
      if (!/\/\s*$/.test(match[4])) stack.push(node);
    }
  }
  if (stack.length !== 1 || !root.children.length) throw new Error('XML: incomplete');
  return root;
}

function children(node, name) {
  return node ? node.children.filter((child) => child.name === name) : [];
}

// Follows a path of child names; null if any is missing.
function find(node, ...path) {
  for (const name of path) {
    node = children(node, name)[0];
    if (!node) return null;
  }
  return node;
}

module.exports = { parse, children, find };
