var exp = module.exports;

/**
 * Count down to zero or timeout and invoke cb finally.
 */
var CountDownLatch = function(count, opts, cb) {
  this.count = count;
  this.cb = cb;
  this.timedOut = false;  // 是否已按超时回调过
  this.finished = false;  // 是否已回调过（超时或计数归零），防止 cb 被调用两次
  var self = this;
  if (opts.timeout) {
    this.timerId = setTimeout(function() {
      if (self.finished) {
        return;
      }
      self.timedOut = true;
      self.finished = true;
      self.timerId = null;
      self.cb(true);
    }, opts.timeout);
  }
};

/**
 * Call when a task finish to count down.
 *
 * @api public
 */
CountDownLatch.prototype.done = function() {
  if(this.timedOut) {
    // 超时后迟到的 done（例如超时后才回来的 kill 响应）直接忽略，避免 cb 被调用两次
    return;
  }
  if(this.count <= 0) {
    throw new Error('illegal state.');
  }

  this.count--;
  if (this.count === 0) {
    this.finished = true;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.cb();
  }
};

/**
 * Create a count down latch
 *
 * @param {Integer} count
 * @param {Object} opts, opts.timeout indicates timeout, optional param
 * @param {Function} cb, cb(isTimeout)
 *
 * @api public
 */
exp.createCountDownLatch = function(count, opts, cb) {
  if(!count || count <= 0) {
    throw new Error('count should be positive.');
  }

  if (!cb && typeof opts === 'function') {
    cb = opts;
    opts = {};
  }

  if(typeof cb !== 'function') {
    throw new Error('cb should be a function.');
  }

  return new CountDownLatch(count, opts, cb);
};
