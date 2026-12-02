var should = require('should');
var toobusyFilter = require('../../../lib/filters/rpc/toobusy');

var mockData = {
  serverId : "connector-server-1",
  msg : "hello",
  opts : {}
};

// `toobusy` is an optional native module that pomelo does not depend on.
var hasToobusy = false;
try {
  require('toobusy');
  hasToobusy = true;
} catch(e) {
  hasToobusy = false;
}

describe('#toobusyFilter',function(){
  it("should pass the rpc request when the server is not busy",function(done){
    var filter = toobusyFilter();
    filter.before(mockData.serverId,mockData.msg,mockData.opts,function(err){
      should.not.exist(err);
      done();
    });
  });

  it("should reject the rpc request when the server is too busy",function(done){
    if(!hasToobusy) {
      this.skip();
      return;
    }

    var filter = toobusyFilter();
    var tries = 0;
    (function attempt() {
      var start = new Date();
      while ((new Date() - start) < 250) {
        for (var i = 0; i < 1e5;) i++;
      }

      filter.before(mockData.serverId,mockData.msg,mockData.opts,function(err){
        if (!!err) {
          err.code.should.eql(500);
          return done();
        }
        if (++tries > 20) {
          return done(new Error('toobusy filter never rejected the request'));
        }
        setTimeout(attempt, 0);
      });
    })();
  });
});
