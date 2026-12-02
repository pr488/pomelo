var should = require('should');
var timeFilter = require('../../../lib/filters/handler/time');
var FilterService = require('../../../lib/common/service/filterService');
var util = require('util');
var mockSession = {
  key : "123"
};

describe("#timeFilter",function(){
  it("should do before filter ok",function(done){
    var service = new FilterService();
    var filter = timeFilter();
    service.before(filter);

    service.beforeFilter(null,mockSession,function(){
      should.exist(mockSession);

      should.exist(mockSession.__startTime__);
      done();
    });
  });

  it("should do after filter by doing before filter ok",function(done){
    var service = new FilterService();
    var filter = timeFilter();
    service.before(filter);
    service.after(filter);

    service.beforeFilter(null,mockSession,function(){
      should.exist(mockSession);
      should.exist(mockSession.__startTime__);

      service.afterFilter(null,{route:"hello"},mockSession,null,function(){
        should.exist(mockSession);
        done();
      });
    });
  });
});
