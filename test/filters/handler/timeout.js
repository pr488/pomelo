var should = require('should');
var timeoutFilter = require('../../../lib/filters/handler/timeout');
var FilterService = require('../../../lib/common/service/filterService');
var util = require('util');
var mockSession = {
  key : "123"
};

describe("#timeoutFilter",function(){
  it("should do before filter ok",function(done){
    var service = new FilterService();
    var filter = timeoutFilter();
    service.before(filter);

    service.beforeFilter(null,mockSession,function(){
      should.exist(mockSession);

      should.exist(mockSession.__timeout__);
      done();
    });
  });

  it("should do after filter by doing before filter ok",function(done){
    var service = new FilterService();
    var filter = timeoutFilter();
    service.before(filter);
    service.after(filter);

    service.beforeFilter(null,mockSession,function(err){
      should.not.exist(err);
      should.exist(mockSession);
      should.exist(mockSession.__timeout__);

      service.afterFilter(null,null,mockSession,null,function(){
        should.exist(mockSession);
        done();
      });
    });
  });
});
