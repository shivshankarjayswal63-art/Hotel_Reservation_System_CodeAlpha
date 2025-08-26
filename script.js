/******************* Utilities *******************/
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const fmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const daysBetween = (a, b) => Math.ceil((b - a) / (1000 * 60 * 60 * 24));
const dateVal = (id) => new Date($(id).value + 'T12:00:00');
const uid = () => 'R' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6).toUpperCase();
const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2; // half-open intervals [start, end)

const toast = (msg, type = 'info') => {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast toast-${type}`;
  t.style.display = 'block';
  setTimeout(() => {
    t.style.display = 'none';
  }, 3000);
};

/******************* Storage Adapter *******************/
class StorageAdapter {
  static read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  
  static write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  
  static clear() {
    localStorage.clear();
  }
}

/******************* Domain Models *******************/
class Room {
  constructor(id, number, category, capacity, price) {
    Object.assign(this, { id, number, category, capacity, price });
  }
}

class Reservation {
  constructor({ id, roomId, roomNumber, guestName, guests, checkIn, checkOut, total, status = 'CONFIRMED' }) {
    Object.assign(this, { id, roomId, roomNumber, guestName, guests, checkIn, checkOut, total, status });
  }
}

class PaymentGateway {
  async charge({ amount, method = 'CARD', cardNumber, name, upiId }) {
    // Simulate processing delay
    await new Promise(r => setTimeout(r, 1500));

    if (method === 'UPI') {
      const upiRegex = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
      if (!upiId || !upiRegex.test(upiId)) {
        throw new Error('Invalid UPI ID. Example: username@upi');
      }
      return {
        ok: true,
        id: 'UPI_' + Math.random().toString(36).slice(2, 9),
        timestamp: new Date().toISOString()
      };
    }

    // Card flow
    if (!name || !cardNumber || cardNumber.replace(/\s/g, '').length < 12) {
      throw new Error('Invalid card details. Please check your information.');
    }
    if (Math.random() < 0.05) {
      throw new Error('Payment declined. Please try a different card.');
    }
    return {
      ok: true,
      id: 'PAY_' + Math.random().toString(36).slice(2, 9),
      timestamp: new Date().toISOString()
    };
  }
}

class Hotel {
  constructor() {
    // Clear old room data to force regeneration with new prices
    if (StorageAdapter.read('rooms', null)) {
      const oldRooms = StorageAdapter.read('rooms', []);
      if (oldRooms.length > 0 && oldRooms[0].price < 1000) {
        // Old USD prices detected, clear and regenerate
        StorageAdapter.clear();
      }
    }
    this.rooms = StorageAdapter.read('rooms', Hotel.seedRooms());
    this.reservations = StorageAdapter.read('reservations', []);
    this.stats = StorageAdapter.read('stats', this.initializeStats());
  }
  
  static seedRooms() {
    const list = [];
    let id = 1, num = 100;
    const add = (count, cat, cap, price) => {
      for (let i = 0; i < count; i++) {
        list.push(new Room(id++, num++, cat, cap, price));
      }
    };
    add(12, 'Standard', 2, 1500);
    add(34, 'Deluxe', 3, 2999);
    add(45, 'Suite', 4, 4999);
    return list;
  }
  
  initializeStats() {
    return {
      totalBookings: 0,
      totalRevenue: 0,
      averageStay: 0,
      peakMonth: 'January',
      lastUpdated: new Date().toISOString()
    };
  }
  
  save() {
    StorageAdapter.write('rooms', this.rooms);
    StorageAdapter.write('reservations', this.reservations);
    StorageAdapter.write('stats', this.stats);
  }
  
  search({ checkIn, checkOut, category, guests }) {
    const resByRoom = new Map();
    for (const r of this.reservations) {
      if (!resByRoom.has(r.roomId)) resByRoom.set(r.roomId, []);
      resByRoom.get(r.roomId).push(r);
    }
    
    const fits = (room) => room.capacity >= guests && (category === 'any' || room.category === category);
    const available = [];
    
    for (const room of this.rooms) {
      if (!fits(room)) continue;
      const bookings = resByRoom.get(room.id) || [];
      const clash = bookings.some(b => overlap(new Date(b.checkIn), new Date(b.checkOut), checkIn, checkOut));
      if (!clash) available.push(room);
    }
    
    return available;
  }
  
  book({ room, guestName, guests, checkIn, checkOut }) {
    const nights = daysBetween(checkIn, checkOut);
    const total = nights * room.price;
    
    const reservation = new Reservation({
      id: uid(),
      roomId: room.id,
      roomNumber: room.number,
      guestName,
      guests,
      checkIn: checkIn.toISOString(),
      checkOut: checkOut.toISOString(),
      total
    });
    
    this.reservations.push(reservation);
    this.updateStats();
    this.save();
    
    return reservation;
  }
  
  cancel(resId) {
    const i = this.reservations.findIndex(r => r.id === resId);
    if (i >= 0) {
      this.reservations.splice(i, 1);
      this.updateStats();
      this.save();
      return true;
    }
    return false;
  }
  
  updateStats() {
    if (this.reservations.length === 0) {
      this.stats = this.initializeStats();
      return;
    }
    
    const totalRevenue = this.reservations.reduce((sum, r) => sum + r.total, 0);
    const totalNights = this.reservations.reduce((sum, r) => {
      const checkIn = new Date(r.checkIn);
      const checkOut = new Date(r.checkOut);
      return sum + daysBetween(checkIn, checkOut);
    }, 0);
    
    this.stats = {
      totalBookings: this.reservations.length,
      totalRevenue,
      averageStay: totalNights / this.reservations.length,
      peakMonth: this.getPeakMonth(),
      lastUpdated: new Date().toISOString()
    };
  }
  
  getPeakMonth() {
    const monthCounts = {};
    this.reservations.forEach(r => {
      const month = new Date(r.checkIn).toLocaleString('default', { month: 'long' });
      monthCounts[month] = (monthCounts[month] || 0) + 1;
    });
    
    return Object.entries(monthCounts)
      .sort(([,a], [,b]) => b - a)[0]?.[0] || 'January';
  }
  
  getTodayStats() {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];
    
    const checkins = this.reservations.filter(r => 
      r.checkIn.startsWith(todayStr)
    ).length;
    
    const checkouts = this.reservations.filter(r => 
      r.checkOut.startsWith(todayStr)
    ).length;
    
    const todayRevenue = this.reservations
      .filter(r => r.checkIn.startsWith(todayStr))
      .reduce((sum, r) => sum + r.total, 0);
    
    return { checkins, checkouts, revenue: todayRevenue };
  }
  
  getOccupancyRate() {
    const today = new Date();
    const occupied = this.reservations.filter(r => {
      const checkIn = new Date(r.checkIn);
      const checkOut = new Date(r.checkOut);
      return today >= checkIn && today < checkOut;
    }).length;
    
    return Math.round((occupied / this.rooms.length) * 100);
  }
}

/******************* Dashboard Controller *******************/
class DashboardController {
  constructor(hotel) {
    this.hotel = hotel;
    this.updateInterval = null;
  }
  
  start() {
    this.updateDashboard();
    this.updateInterval = setInterval(() => this.updateDashboard(), 30000); // Update every 30 seconds
  }
  
  stop() {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
    }
  }
  
  updateDashboard() {
    this.updateHeaderStats();
    this.updateOverviewCards();
    this.updateResultsCount();
    this.updateReservationsCount();
  }
  
  updateHeaderStats() {
    const totalRooms = this.hotel.rooms.length;
    const availableRooms = totalRooms - this.hotel.getOccupancyRate() / 100 * totalRooms;
    
    $('#totalRooms').textContent = totalRooms;
    $('#availableRooms').textContent = Math.round(availableRooms);
  }
  
  updateOverviewCards() {
    const todayStats = this.hotel.getTodayStats();
    
    $('#todayCheckins').textContent = todayStats.checkins;
    $('#todayCheckouts').textContent = todayStats.checkouts;
    $('#todayRevenue').textContent = fmt.format(todayStats.revenue);
    
    // Update occupancy percentage
    const occupancyRate = this.hotel.getOccupancyRate();
    $('#occupancyPercent').textContent = `${occupancyRate}%`;
    
    // Update revenue chart with random data for demo
    this.updateRevenueChart();
  }
  
  updateRevenueChart() {
    const bars = $$('.chart-bar');
    bars.forEach((bar, index) => {
      const height = Math.random() * 60 + 20; // Random height between 20-80%
      bar.style.height = `${height}%`;
    });
  }
  
  updateResultsCount() {
    const resultsContainer = $('#results');
    const count = resultsContainer.children.length;
    const countElement = $('#resultsCount');
    
    if (countElement) {
      countElement.textContent = `${count} room${count !== 1 ? 's' : ''} found`;
    }
  }
  
  updateReservationsCount() {
    const count = this.hotel.reservations.length;
    const countElement = $('#reservationsCount');
    
    if (countElement) {
      countElement.textContent = `${count} active`;
    }
  }
}

/******************* App Controller *******************/
const hotel = new Hotel();
const gateway = new PaymentGateway();
const dashboard = new DashboardController(hotel);

function renderResults(rooms, searchCtx) {
  const wrap = $('#results');
  wrap.innerHTML = '';
  
  if (!rooms.length) {
    wrap.innerHTML = '<div class="muted fade-in">No rooms available for the selected criteria.</div>';
    return;
  }
  
  rooms.forEach((room, index) => {
    const el = document.createElement('div');
    el.className = 'room slide-in';
    el.style.animationDelay = `${index * 0.1}s`;
    
    el.innerHTML = `
      <div style="width:56px;height:56px;border-radius:12px;background:#0c142e;border:1px solid #223056;display:grid;place-items:center">
        🛏️
      </div>
      <div style="flex:1">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <strong>Room ${room.number}</strong>
          <span class="pill">${room.category}</span>
          <span class="pill">Sleeps ${room.capacity}</span>
        </div>
        <div class="mt8 muted">${fmt.format(room.price)}/night</div>
        <div class="mt8" style="font-size:12px;color:var(--acc)">
          ⭐ ${room.category === 'Suite' ? 'Premium' : room.category === 'Deluxe' ? 'Comfort' : 'Standard'} experience
        </div>
      </div>
      <div class="right">
        <div class="price">${fmt.format(room.price)}</div>
        <button class="btn mt8">
          <span class="btn-icon">🔒</span>
          Book Now
        </button>
      </div>`;
    
    const btn = el.querySelector('button');
    btn.addEventListener('click', () => openPayment(room, searchCtx));
    wrap.appendChild(el);
  });
  
  dashboard.updateResultsCount();
}

function renderReservations() {
  const wrap = $('#reservations');
  wrap.innerHTML = '';
  
  if (!hotel.reservations.length) {
    wrap.innerHTML = '<div class="muted fade-in">No reservations yet. Start by searching for available rooms!</div>';
    dashboard.updateReservationsCount();
    return;
  }
  
  hotel.reservations.slice().reverse().forEach((r, index) => {
    const ci = new Date(r.checkIn), co = new Date(r.checkOut);
    const el = document.createElement('div');
    el.className = 'room slide-in';
    el.style.animationDelay = `${index * 0.1}s`;
    
    el.innerHTML = `
      <div style="width:46px;height:46px;border-radius:10px;background:#0c142e;border:1px solid #223056;display:grid;place-items:center">
        📄
      </div>
      <div style="flex:1">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <strong>#${r.id}</strong>
          <span class="pill">Room ${r.roomNumber}</span>
          <span class="pill">${r.guests} guest${r.guests !== 1 ? 's' : ''}</span>
        </div>
        <div class="mt8 muted">${ci.toDateString()} → ${co.toDateString()}</div>
        <div class="mt8">
          <span class="badge">Total: ${fmt.format(r.total)}</span>
          <span class="badge" style="margin-left:8px;background:var(--success);color:white;">
            ${r.status}
          </span>
        </div>
      </div>
      <div class="right">
        <button class="btn-outline" data-view>Details</button>
        <button class="btn-danger mt8" data-cancel>Cancel</button>
      </div>`;
    
    el.querySelector('[data-cancel]').addEventListener('click', () => {
      if (confirm(`Cancel reservation ${r.id}? This action cannot be undone.`)) {
        hotel.cancel(r.id);
        renderReservations();
        toast('Reservation cancelled successfully.', 'success');
        dashboard.updateDashboard();
      }
    });
    
    el.querySelector('[data-view]').addEventListener('click', () => {
      showReservationDetails(r);
    });
    
    wrap.appendChild(el);
  });
  
  dashboard.updateReservationsCount();
}

function showReservationDetails(reservation) {
  const ci = new Date(reservation.checkIn);
  const co = new Date(reservation.checkOut);
  const nights = daysBetween(ci, co);
  
  const details = `
Reservation Details

ID: ${reservation.id}
Room: ${reservation.roomNumber}
Guest: ${reservation.guestName}
Guests: ${reservation.guests}
Check-in: ${ci.toLocaleString()}
Check-out: ${co.toLocaleString()}
Duration: ${nights} night${nights !== 1 ? 's' : ''}
Total: ${fmt.format(reservation.total)}
Status: ${reservation.status}
  `;
  
  alert(details);
}

/*** Payment & Booking ***/
let pendingBooking = null; // {room, ctx}
let selectedPaymentMethod = 'CARD'; // 'CARD' | 'UPI'

function selectPaymentMethod(method) {
  selectedPaymentMethod = method;
  const isCard = method === 'CARD';
  const tabCard = $('#tabCard');
  const tabUPI = $('#tabUPI');
  const cardSection = $('#payCardSection');
  const upiSection = $('#payUpiSection');
  if (tabCard && tabUPI) {
    tabCard.classList.toggle('active', isCard);
    tabUPI.classList.toggle('active', !isCard);
  }
  if (cardSection && upiSection) {
    cardSection.style.display = isCard ? 'block' : 'none';
    upiSection.style.display = isCard ? 'none' : 'block';
  }
}

function openPayment(room, ctx) {
  pendingBooking = { room, ctx };
  const { checkIn, checkOut } = ctx;
  const nights = daysBetween(checkIn, checkOut);
  
  $('#paySummary').textContent = `Room ${room.number} • ${room.category} • ${nights} night${nights !== 1 ? 's' : ''} • ${fmt.format(nights * room.price)}`;
  $('#payModal').showModal();
  
  // Clear previous form data
  $('#cardName').value = '';
  $('#cardNumber').value = '';
  $('#exp').value = '';
  $('#cvv').value = '';
  const upi = $('#upiId'); if (upi) upi.value = '';
  selectPaymentMethod('CARD');
}

async function handlePay() {
  if (!pendingBooking) return;
  
  const name = ($('#cardName')?.value || '').trim();
  const card = ($('#cardNumber')?.value || '').trim();
  const exp = ($('#exp')?.value || '').trim();
  const cvv = ($('#cvv')?.value || '').trim();
  const upiId = ($('#upiId')?.value || '').trim();
  
  if (selectedPaymentMethod === 'CARD') {
    if (!name || !card || !exp || !cvv) {
      toast('Please fill in all card fields.', 'error');
      return;
    }
    if (card.replace(/\s/g, '').length < 12) {
      toast('Please enter a valid card number.', 'error');
      return;
    }
  } else {
    if (!upiId) {
      toast('Please enter a valid UPI ID.', 'error');
      return;
    }
  }
  
  try {
    $('#payNow').disabled = true;
    $('#payNow').innerHTML = '<span class="btn-icon">⏳</span>Processing…';
    const { room, ctx } = pendingBooking; const totalAmount = daysBetween(ctx.checkIn, ctx.checkOut) * room.price;
    await gateway.charge({ amount: totalAmount, method: selectedPaymentMethod, cardNumber: card, name, upiId });
    
    const { checkIn, checkOut, guests } = ctx;
    const guestName = selectedPaymentMethod === 'UPI' ? (upiId || 'UPI Payer') : (name || 'Guest');
    const res = hotel.book({ room, guestName, guests, checkIn, checkOut });
    
    pendingBooking = null;
    $('#payModal').close();
    
    renderReservations();
    toast(`🎉 Booking confirmed! Reservation #${res.id}`, 'success');
    
    // Refresh availability and dashboard
    searchRooms();
    dashboard.updateDashboard();
    
  } catch (err) {
    toast(err.message || 'Payment failed. Please try again.', 'error');
  } finally {
    $('#payNow').disabled = false;
    $('#payNow').innerHTML = '<span class="btn-icon">💳</span>Pay Now';
  }
}

/******************* Search Controller *******************/
function searchRooms() {
  const checkIn = dateVal('#checkIn');
  const checkOut = dateVal('#checkOut');
  
  if (!(checkIn instanceof Date) || isNaN(checkIn) || !(checkOut instanceof Date) || isNaN(checkOut)) {
    $('#results').innerHTML = '<div class="muted fade-in">Please select valid dates to search.</div>';
    return;
  }
  
  if (checkOut <= checkIn) {
    $('#results').innerHTML = '<div class="muted fade-in">Check-out date must be after check-in date.</div>';
    return;
  }
  
  const category = $('#category').value;
  const guests = parseInt($('#guests').value, 10);
  
  const rooms = hotel.search({ checkIn, checkOut, category, guests });
  renderResults(rooms, { checkIn, checkOut, guests });
}

/******************* Quick Actions *******************/
function showQuickStats() {
  $('#statsModal').showModal();
}

function exportData() {
  const data = {
    rooms: hotel.rooms,
    reservations: hotel.reservations,
    stats: hotel.stats,
    exportDate: new Date().toISOString()
  };
  
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hotel-data-${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
  
  toast('Data exported successfully!', 'success');
}

function clearAllData() {
  if (confirm('⚠️ This will permanently delete ALL reservations and reset the system. Are you sure?')) {
    if (confirm('This action cannot be undone. Type "DELETE" to confirm:')) {
      const input = prompt('Type "DELETE" to confirm:');
      if (input === 'DELETE') {
        hotel.reservations = [];
        hotel.stats = hotel.initializeStats();
        hotel.save();
        renderReservations();
        dashboard.updateDashboard();
        toast('All data cleared successfully.', 'success');
      }
    }
  }
}

function showHelp() {
  const helpText = `
Hotel Reservation System - Help

🔍 Search Rooms:
- Select check-in and check-out dates
- Choose room category and number of guests
- Click "Search Availability" to find rooms

📋 Book a Room:
- Click "Book Now" on any available room
- Fill in payment details
- Confirm booking

📊 Dashboard Features:
- View today's check-ins/check-outs
- Monitor revenue and occupancy
- Quick actions for system management

💡 Tips:
- Dates are automatically validated
- Results exclude overlapping bookings
- All data is stored locally on your device
  `;
  
  alert(helpText);
}

/******************* Event Listeners *******************/
function setupEventListeners() {
  $('#searchBtn').addEventListener('click', searchRooms);
  $('#payNow').addEventListener('click', handlePay);
  $('#closePay').addEventListener('click', () => $('#payModal').close());
  $('#closeStats').addEventListener('click', () => $('#statsModal').close());
  const sign = $('#hotelSignboard');
  if (sign) sign.addEventListener('click', showQuickStats);
  
  // Close modals when clicking outside
  window.addEventListener('click', (e) => {
    if (e.target.tagName === 'DIALOG') {
      e.target.close();
    }
  });
  
  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) {
      switch (e.key) {
        case 's':
          e.preventDefault();
          searchRooms();
          break;
        case 'h':
          e.preventDefault();
          showHelp();
          break;
      }
    }
  });
}

/******************* Initialization *******************/
function init() {
  // Set default dates: today + 1, +2
  const t = new Date();
  const ci = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
  const co = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 2);
  const toISO = d => d.toISOString().slice(0, 10);
  
  $('#checkIn').value = toISO(ci);
  $('#checkOut').value = toISO(co);
  
  // Setup event listeners
  setupEventListeners();
  
  // Splash popup on first load each session
  const splash = $('#splashModal');
  if (splash && !sessionStorage.getItem('splashShown')) {
    splash.showModal();
    const closeSplash = () => { if (splash.open) splash.close(); };
    setTimeout(closeSplash, 2500);
    splash.addEventListener('click', closeSplash, { once: true });
    document.addEventListener('keydown', closeSplash, { once: true });
    sessionStorage.setItem('splashShown', '1');
  }
  
  // Initialize dashboard
  dashboard.start();
  
  // Initial render
  searchRooms();
  renderReservations();
  
  // Welcome message
  setTimeout(() => {
    toast('Welcome to Hotel Reservation System! 🏨', 'success');
  }, 1000);
}

// Start the application when DOM is loaded
document.addEventListener('DOMContentLoaded', init);

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  dashboard.stop();
});
