(() => {
  const form = document.getElementById("bookingForm");
  const checkIn = document.getElementById("checkInDate");
  const checkOut = document.getElementById("checkOutDate");
  const total = document.getElementById("totalPrice");
  const button = form.querySelector("button");
  const price = Math.round(Number(form.dataset.price) * 100);
  const day = 86_400_000;

  function updateDates() {
    const start = Date.parse(checkIn.value || checkIn.min);
    checkOut.min = new Date(start + day).toISOString().slice(0, 10);
    checkOut.max = new Date(start + Number(form.dataset.limit) * day).toISOString().slice(0, 10);
    const nights = (checkOut.valueAsNumber - checkIn.valueAsNumber) / day;
    const amount = form.checkValidity() ? (nights * price) / 100 : 0;
    total.textContent = "\u20b9" + amount.toLocaleString("en-IN");
  }

  checkIn.addEventListener("change", () => {
    if (checkOut.value && checkOut.value <= checkIn.value) checkOut.value = "";
    updateDates();
  });
  checkOut.addEventListener("change", updateDates);
  updateDates();

  function setBusy(busy) {
    button.disabled = checkIn.disabled = checkOut.disabled = busy;
  }

  async function verify(payment) {
    try {
      const result = await postJson("/listings/verify-payment", payment);
      if (!result) return;
      if (!result.success) await notify("info", result.message);
      window.location.assign("/listings/mybookings");
    } catch (error) {
      await notify("warning", error.message + " Check My Bookings before paying again.");
      window.location.assign("/listings/mybookings");
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled || !form.reportValidity()) return;
    if (!window.Razorpay) {
      notify("error", "Checkout could not load. Refresh the page and try again.");
      return;
    }
    setBusy(true);
    try {
      const order = await postJson("/listings/" + form.dataset.id + "/payments", {
        checkInDate: checkIn.value,
        checkOutDate: checkOut.value,
        expectedAmount: price * ((checkOut.valueAsNumber - checkIn.valueAsNumber) / day),
      });
      if (!order) return;
      const checkout = new window.Razorpay({
        key: order.key,
        amount: order.amount,
        currency: order.currency,
        order_id: order.id,
        timeout: order.timeout,
        name: "StayMint",
        description: "Hotel booking",
        handler: verify,
        modal: { ondismiss: () => setBusy(false) },
      });
      checkout.open();
    } catch (error) {
      setBusy(false);
      notify("error", error.message);
    }
  });
})();
