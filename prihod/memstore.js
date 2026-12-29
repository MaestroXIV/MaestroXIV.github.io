/* In-memory store with the same interface as the Google Sheet. Used by the demo and the tests. */
function MemStore(data, onChange) {
  data = data || {};
  function key(t) { var c = Core.TABLES[t.split(':')[0]].cols; return Object.keys(c)[0]; }
  function done() { if (onChange) onChange(data); }
  return {
    data: data,
    all: function (t) { return (data[t] || []).map(function (r) { return Object.assign({}, r); }); },
    insert: function (t, o) { (data[t] = data[t] || []).push(Object.assign({}, o)); done(); },
    update: function (t, id, patch) { var k = key(t); (data[t] || []).forEach(function (r) { if (r[k] === id) Object.assign(r, patch); }); done(); },
    prune: function (t, f) { data[t] = (data[t] || []).filter(function (r) { return !f(r); }); done(); }
  };
}
if (typeof module !== 'undefined') { var Core = require('./core.js'); module.exports = MemStore; }
