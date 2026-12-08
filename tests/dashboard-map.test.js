const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const dashboardSource = appSource.slice(appSource.indexOf('function managedListing('), appSource.indexOf('\nfunction bindDashboard('));
const mapSource = fs.readFileSync(path.join(__dirname, '..', 'maps.js'), 'utf8');
const paymentsSource = fs.readFileSync(path.join(__dirname, '..', 'payments.js'), 'utf8');

for (const role of ['Owner', 'Admin', 'User']) {
  test(`${role} dashboard keeps the property map outside the listing form`, async () => {
    const rooms = [{ id: 1, title: 'Room', status: 'Approved', rent: 5000, locality: 'Wakad', city: 'Pune', latitude: 18.5, longitude: 73.8 }];
    for (const [id,status,payment_state] of [[2,'Pending',null],[3,'Pending','Due'],[4,'Pending','Submitted'],[5,'Rejected',null]]) {
      rooms.push({...rooms[0],id,status,payment_state,fee_rupees:20,reference:payment_state==='Submitted'?'123456789012':null});
    }
    let html, mappedRooms, editRoom;
    const edited = [];
    const requests = [];
    const context = vm.createContext({
      session: { user: { id: 1, name: 'Account', role } },
      showAllAdminListings: false,
      api: async route => { requests.push(route); return route.includes('overview') ? { users: 1, properties: 1, pending: 0, commission: {fee_rupees:20, upi_id:''} } : { properties: rooms, enquiries: [] }; },
      esc: String, money: value => String(value), enquiryItem: () => '', loadNotifications() {}, bindDashboard() {},
      openModal: markup => { html = markup; },
      showListingForm: room => edited.push(room.id),
      $: () => ({ querySelectorAll: () => [], addEventListener() {} })
    });
    vm.runInContext(mapSource, context);
    vm.runInContext(paymentsSource, context);
    context.initDashboardMap = (properties, onEdit) => { mappedRooms = properties; editRoom = onEdit; };
    vm.runInContext(dashboardSource, context);
    await context.dashboard();
    if (role === 'User') {
      assert.doesNotMatch(html, /id="dashboardMap"/);
      assert.doesNotMatch(html, /data-pay|data-review|feeSettings|UPI reference/);
      assert.deepEqual(requests,['/favourites','/enquiries']);
      assert.equal(mappedRooms, undefined);
    } else {
      assert.match(html, /id="dashboardMap"/);
      assert.doesNotMatch(html, /id="listingForm"/);
      assert.ok(html.indexOf('id="dashboardMap"') < html.indexOf('id="addListing"'));
      assert.equal(mappedRooms, rooms);
      editRoom(rooms[0]);
      assert.deepEqual(edited, [1]);
      assert.ok(requests.includes(role === 'Admin' ? '/admin/properties' : '/owner/properties'));
      if(role==='Admin'){
        assert.match(html,/data-review="4"/);
        assert.match(html,/id="feeSettings"/);
        assert.doesNotMatch(html,/data-pay=/);
      } else {
        assert.deepEqual([...html.matchAll(/data-pay="(\d+)"/g)].map(match=>match[1]),['3']);
        assert.match(html,/Pay 20 listing fee/);
        assert.doesNotMatch(html,/data-review|feeSettings/);
      }
    }
  });
}

test('owner can submit a UPI reference and admin can confirm the matching credit from the review screen', async () => {
  const reference = '012345678901';
  const p = {id:8,title:'Room',ownerName:'Owner',fee_rupees:20,upi_id:'demo@upi'};
  const requests = [];
  const confirmButton = {dataset:{decision:'confirm'}};
  const elements = {
    backToDashboard:{}, transferForm:{}, feeForm:{},
    modalBody:{querySelectorAll:() => [confirmButton]}
  };
  let html;
  const context = vm.createContext({
    $:id => elements[id], esc:String, money:value => '₹'+value,
    openModal:markup => { html=markup; }, dashboard() {}, loadProperties() {},
    toast:message => assert.equal(message,'OK'),
    api:async (path,opts) => {requests.push([path,opts.method,JSON.parse(opts.body)]);return {message:'OK'};}
  });
  vm.runInContext(paymentsSource, context);
  context.showOwnerPayment(p);
  assert.match(html,/demo@upi/);
  assert.match(html,/₹20/);
  assert.match(html,/Submit transfer for verification/);
  await elements.transferForm.onsubmit({preventDefault(){},currentTarget:{elements:{reference:{value:reference},receipt:{files:[]}},querySelector:()=>({})}});
  assert.deepEqual(requests[0],['/owner/properties/8/payment','POST',{reference,receipt_image:null}]);
  context.showPaymentReview({...p,reference});
  assert.match(html,/012345678901/);
  await confirmButton.onclick();
  assert.deepEqual(requests[1],['/admin/properties/8/payment','PATCH',{reference,decision:'confirm'}]);
  context.showFeeSettings({fee_rupees:20,upi_id:'demo@upi'});
  await elements.feeForm.onsubmit({preventDefault(){},currentTarget:{elements:{fee:{value:'35'},upi:{value:'second@upi'}}}});
  assert.deepEqual(requests[2],['/admin/commission','PUT',{fee_rupees:35,upi_id:'second@upi'}]);
});
