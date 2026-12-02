var should = require('should');
var rpcLogFilter = require('../../../lib/filters/rpc/rpcLog');

var mockData = {
  serverId : "connector-server-1",
  msg : {service: "test.service", args: []},
  opts : {}
};

describe('#rpcLogFilter',function(){
  it("should do after filter by before filter",function(done){
    var filter = rpcLogFilter();
    filter.before(mockData.serverId,mockData.msg,mockData.opts,function(){
      should.exist(mockData.opts.__start_time__);

      filter.after(mockData.serverId,mockData.msg,mockData.opts,function(err){
        should.not.exist(err);
        should.exist(mockData.opts.__start_time__);
        done();
      });
    });
  });
});
