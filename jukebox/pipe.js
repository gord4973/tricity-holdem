'use strict';
// Pipe an upstream Node stream to an HTTP response without crashing on disconnects
// or HTTP/2 stream errors. Always destroy the upstream when either side ends.

function pipeNodeStream(req, res, nodeStream) {
  let closed = false;
  const destroyUpstream = () => {
    if (closed) return;
    closed = true;
    try { if (nodeStream && !nodeStream.destroyed) nodeStream.destroy(); } catch (e) {}
  };
  const fail = err => {
    destroyUpstream();
    if (!res.headersSent) {
      try { res.status(502).json({ ok: 0, error: (err && err.message) || 'Stream failed' }); } catch (e) {
        try { res.end(); } catch (e2) {}
      }
    } else {
      try { res.destroy(); } catch (e) {}
    }
  };

  if (!nodeStream) {
    if (!res.headersSent) res.status(502).end();
    return;
  }

  nodeStream.on('error', fail);
  res.on('error', destroyUpstream);
  res.on('close', destroyUpstream);
  if (req) {
    req.on('close', destroyUpstream);
    req.on('aborted', destroyUpstream);
    req.on('error', destroyUpstream);
  }
  nodeStream.pipe(res);
}

module.exports = { pipeNodeStream };
