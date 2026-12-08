function listingStage(p) {
  if (p.payment_state === 'Due') return 'Awaiting payment';
  if (p.payment_state === 'Submitted') return 'Payment in review';
  return p.status === 'Approved' ? 'Published' : p.status;
}

function paymentSummary(p) {
  return `<dl class="payment-summary"><div><dt>Listing fee</dt><dd>${money(p.fee_rupees)}</dd></div>
    <div><dt>Receiving UPI ID</dt><dd>${esc(p.upi_id)}</dd></div>
    ${p.reference ? `<div><dt>UPI reference</dt><dd>${esc(p.reference)}</dd></div>` : ''}</dl>`;
}

function paymentDialog(p, heading, content) {
  openModal(`<button class="smallbtn" id="backToDashboard">← Dashboard</button><h2>${heading}</h2>
    <p>${esc(p.title)} · ${esc(p.ownerName)}</p>${paymentSummary(p)}${content}`);
  $('backToDashboard').onclick = dashboard;
}

function showOwnerPayment(p) {
  paymentDialog(p, 'Pay the listing fee', `<p>Transfer ${money(p.fee_rupees)} to the UPI ID above using your payment app. If you have already paid, submit the reference from that transfer.</p>
    <form class="form" id="transferForm">
    <label>UPI reference (UTR)<input name="reference" inputmode="numeric" pattern="[0-9]{12}" minlength="12" maxlength="12" required placeholder="12 digits from your bank receipt"></label>
    <label>Receipt image (optional)<input type="file" name="receipt" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"></label>
    <small>Upload a JPG, PNG or WebP up to 1.4 MB. The admin can see this image while checking your transfer.</small>
    <button class="btn dark" type="submit">Submit transfer for verification</button></form>`);
  $('transferForm').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.receipt.files[0];
    if (file && (file.size > 1400000 || !roomPhotoType(file))) return toast('Choose a JPG, PNG or WebP receipt up to 1.4 MB.');
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      const receipt_image = file ? await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error('Could not read the receipt image.'));
        reader.readAsDataURL(new Blob([file], { type: roomPhotoType(file) }));
      }) : null;
      const result = await api('/owner/properties/' + p.id + '/payment', {method:'POST', body:JSON.stringify({reference:form.elements.reference.value, receipt_image})});
      toast(result.message);
      await dashboard();
    } catch (error) { toast(error.message); } finally { button.disabled = false; }
  };
}

function showFeeSettings(settings) {
  openModal(`<button class="smallbtn" id="backToDashboard">← Dashboard</button><h2>Listing fee settings</h2>
    <form id="feeForm" class="form"><label>Fixed fee per listing (₹)<input type="number" name="fee" min="1" step="1" required value="${esc(settings.fee_rupees)}"></label>
    <label>Receiving UPI ID<input name="upi" required maxlength="255" value="${esc(settings.upi_id)}" autocapitalize="none" spellcheck="false" placeholder="Your UPI ID"></label>
    <p class="muted">Changes apply to newly approved listings. Owners with an existing payment request keep their original fee and UPI ID.</p>
    <button class="btn dark">Save payment settings</button></form>`);
  $('backToDashboard').onclick = dashboard;
  $('feeForm').onsubmit = async event => {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    try {
      const result = await api('/admin/commission', {method:'PUT', body:JSON.stringify({fee_rupees:Number(fields.fee.value), upi_id:fields.upi.value.trim()})});
      toast(result.message);
      await dashboard();
    } catch (error) { toast(error.message); }
  };
}

function showPaymentReview(p) {
  paymentDialog(p, 'Verify incoming transfer', `<p>Check your receiving bank account for a credit matching this amount and reference. Confirming will publish the listing.</p>
    ${p.has_receipt ? '<button class="smallbtn" id="showReceipt">View receipt image</button><div id="receiptImage"></div>' : ''}
    <div class="dash-actions"><button class="btn dark" data-decision="confirm">Confirm credit &amp; publish</button>
    <button class="btn ghost" data-decision="return">Return reference to owner</button></div>`);
  if (p.has_receipt) $('showReceipt').onclick = async event => {
    const button = event.currentTarget;
    const container = $('receiptImage');
    try {
      const {receipt_image} = await api('/admin/properties/' + p.id + '/receipt');
      const image = document.createElement('img');
      image.src = receipt_image;
      image.alt = 'Transfer receipt supplied by the property owner';
      container.replaceChildren(image);
      button.hidden = true;
    } catch (error) { toast(error.message); }
  };
  $('modalBody').querySelectorAll('[data-decision]').forEach(button => button.onclick = async () => {
    button.disabled = true;
    try {
      const result = await api('/admin/properties/' + p.id + '/payment', {method:'PATCH', body:JSON.stringify({decision:button.dataset.decision, reference:p.reference})});
      toast(result.message);
      await dashboard();
      loadProperties();
    } catch (error) { toast(error.message); } finally { button.disabled = false; }
  });
}
