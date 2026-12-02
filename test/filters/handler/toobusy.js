var should = require('should');
var toobusyFilter = require('../../../lib/filters/handler/toobusy');
var FilterService = require('../../../lib/common/service/filterService');
var util = require('util');
var mockSession = {
  key : "123"
};

// `toobusy` is an optional native module that pomelo does not depend on.
// Without it the filter always passes, so the busy case cannot be triggered.
var hasToobusy = false;
try {
  require('toobusy');
  hasToobusy = true;
} catch(e) {
  hasToobusy = false;
}

describe("#toobusyFilter",function(){
  it("should do before filter ok",function(done){
    var service = new FilterService();
    var filter = toobusyFilter();
    service.before(filter);

    service.beforeFilter(null,mockSession,function(err){
      should.not.exist(err);
      should.exist(mockSession);
      done();
    });
  });

  it("should do before filter error because of too busy",function(done){
    if(!hasToobusy) {
      this.skip();
      return;
    }

    var service = new FilterService();
    var filter = toobusyFilter();
    service.before(filter);

    var tries = 0;
    function load() {
      var start = new Date();
      while ((new Date() - start) < 250) {
        for (var i = 0; i < 1e5;) i++;
      }

      service.beforeFilter(null,mockSession,function(err){
        should.exist(mockSession);
        if (!!err) {
          err.code.should.eql(500);
          return done();
        }
        if (++tries > 20) {
          return done(new Error('toobusy filter never rejected the request'));
        }
        setTimeout(load, 0);
      });
    }
    load();
  });
});
