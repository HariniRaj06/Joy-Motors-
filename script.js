console.log("✅ script.js is loaded!");

const DB_NAME = 'ServiceManagementDB';
const DB_VERSION = 1;
const STORE_NAME = 'bills';

let currentPage = 1;
const PAGE_SIZE = 30;
let currentBillsData = [];
let billToDelete = null;

function formatDate(dateString) {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    
    return `${day}-${month}-${year}`;
}

// Initialize IndexedDB
class BillingDatabase {
    constructor() {
        this.db = null;
        this.initDatabase();
    }

    initDatabase() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onerror = (event) => {
                console.error('Database error:', event.target.error);
                reject(event.target.error);
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                console.log('Database opened successfully');
                resolve(this.db);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { 
                        keyPath: 'id', 
                        autoIncrement: true 
                    });
                    store.createIndex('date', 'date', { unique: false });
                    store.createIndex('customerName', 'customerName', { unique: false });
                    store.createIndex('vehicleNumber', 'vehicleNumber', { unique: false });
                }
            };
        });
    }

    async getDatabase() {
        if (this.db) return this.db;
        return this.initDatabase();
    }
    async addBill(bill) {
    try {
        const db = await this.getDatabase();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);

            // ✅ Calculate section totals
            const outsideLatheTotal = bill.outsideLatheItems?.reduce(
                (sum, item) => sum + (Number(item.price) || 0), 0
            ) || 0;

            const tinkerPaintTotal = bill.tinkerPaintItems?.reduce(
                (sum, item) => sum + (Number(item.price) || 0), 0
            ) || 0;

            const laborTotal =
                (bill.laborItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0) +
                outsideLatheTotal +
                tinkerPaintTotal;

            const serviceCost = bill.products?.reduce(
                (sum, product) => sum + (Number(product.total) || 0), 0
            ) || 0;

            const discount = Number(bill.discount) || 0;

            // ✅ Add serial numbers
            const productsWithSerial = bill.products?.map((product, index) => ({
                ...product, serialNo: index + 1
            })) || [];

            const laborItemsWithSerial = bill.laborItems?.map((item, index) => ({
                ...item, serialNo: index + 1
            })) || [];

            const outsideLatheWithSerial = bill.outsideLatheItems?.map((item, index) => ({
                ...item, serialNo: index + 1
            })) || [];

            const tinkerPaintWithSerial = bill.tinkerPaintItems?.map((item, index) => ({
                ...item, serialNo: index + 1
            })) || [];

            // ✅ Final bill object
            const finalBill = {
                ...bill,
                products: productsWithSerial,
                laborItems: laborItemsWithSerial,
                outsideLatheItems: outsideLatheWithSerial,
                tinkerPaintItems: tinkerPaintWithSerial,
                outsideLatheCharges: outsideLatheTotal,
                tinkerPaintCharges: tinkerPaintTotal,
                laborTotal: laborTotal,
                serviceCost: serviceCost,
                totalAmount: serviceCost + laborTotal - discount,
                createdAt: new Date().toISOString()
            };

            const request = store.add(finalBill);

            request.onsuccess = () => resolve(request.result);
            request.onerror = (e) => reject(e.target.error);
        });
    } catch (error) {
        console.error('Error adding bill:', error);
        throw error;
    }
}


    async getBillById(id) {
        console.log("🔍 Fetching bill ID:", id);
        try {
            const db = await this.getDatabase();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction([STORE_NAME], 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.get(id);

                request.onsuccess = () => {
                    console.log("📜 Retrieved Bill Data:", request.result);
                    resolve(request.result);
                };
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('Error getting bill:', error);
            throw error;
        }
    }

    async getAllBills() {
        try {
            const db = await this.getDatabase();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction([STORE_NAME], 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.getAll();

                request.onsuccess = () => {
                    const bills = request.result.sort((a, b) => 
                        new Date(b.createdAt) - new Date(a.createdAt)
                    );
                    resolve(bills);
                };
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('Error getting bills:', error);
            throw error;
        }
    }

async migrateSerialNumbers() {
    try {
        const bills = await this.getAllBills();
        let hasChanges = false;
        console.log(`Starting serial number migration for ${bills.length} bills`);

        for (const bill of bills) {
            let billUpdated = false;

            // Migrate products if they don't have serial numbers
            if (bill.products && bill.products.length > 0) {
                const needsMigration = bill.products.some(product => !product.serialNo);
                if (needsMigration) {
                    console.log(`Migrating products for bill ${bill.id}`);
                    bill.products = bill.products.map((product, index) => ({
                        ...product,
                        serialNo: product.serialNo || (index + 1)
                    }));
                    billUpdated = true;
                }
            }

            // Migrate labor items if they don't have serial numbers
            if (bill.laborItems && bill.laborItems.length > 0) {
                const needsMigration = bill.laborItems.some(item => !item.serialNo);
                if (needsMigration) {
                    console.log(`Migrating labor items for bill ${bill.id}`);
                    bill.laborItems = bill.laborItems.map((item, index) => ({
                        ...item,
                        serialNo: item.serialNo || (index + 1)
                    }));
                    billUpdated = true;
                }
            }

            // ✅ Migrate outsideLatheItems if missing serial numbers
            if (bill.outsideLatheItems && bill.outsideLatheItems.length > 0) {
                const needsMigration = bill.outsideLatheItems.some(item => !item.serialNo);
                if (needsMigration) {
                    console.log(`Migrating outsideLatheItems for bill ${bill.id}`);
                    bill.outsideLatheItems = bill.outsideLatheItems.map((item, index) => ({
                        ...item,
                        serialNo: item.serialNo || (index + 1)
                    }));
                    billUpdated = true;
                }
            }

            // ✅ Migrate tinkerPaintItems if missing serial numbers
            if (bill.tinkerPaintItems && bill.tinkerPaintItems.length > 0) {
                const needsMigration = bill.tinkerPaintItems.some(item => !item.serialNo);
                if (needsMigration) {
                    console.log(`Migrating tinkerPaintItems for bill ${bill.id}`);
                    bill.tinkerPaintItems = bill.tinkerPaintItems.map((item, index) => ({
                        ...item,
                        serialNo: item.serialNo || (index + 1)
                    }));
                    billUpdated = true;
                }
            }

            if (billUpdated) {
                await this.updateBill(bill);
                hasChanges = true;
            }
        }

        if (hasChanges) {
            console.log('Serial number migration completed successfully');
        } else {
            console.log('No bills needed serial number migration');
        }
    } catch (error) {
        console.error('Error during serial number migration:', error);
    }
}

async updateBill(bill) {
    console.log('Attempting to update bill:', bill);
    try {
        const db = await this.getDatabase();
        const existingBill = await this.getBillById(bill.id);
        console.log("📌 Existing Bill Before Update:", existingBill);

        const updatedBill = {
            ...existingBill,  
            ...bill,  
            updatedAt: new Date().toISOString(),
            laborItems: Array.isArray(bill.laborItems) && bill.laborItems.length > 0 
                ? bill.laborItems 
                : (existingBill.laborItems || []),
            outsideLatheItems: Array.isArray(bill.outsideLatheItems) && bill.outsideLatheItems.length > 0 
                ? bill.outsideLatheItems 
                : (existingBill.outsideLatheItems || []),
            tinkerPaintItems: Array.isArray(bill.tinkerPaintItems) && bill.tinkerPaintItems.length > 0 
                ? bill.tinkerPaintItems 
                : (existingBill.tinkerPaintItems || [])
        };

        console.log("✅ Final Bill To Be Saved:", updatedBill);

        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.put(updatedBill);

            request.onsuccess = () => {
                console.log('Bill updated successfully');
                resolve(request.result);
            };
            request.onerror = (event) => {
                console.error('Update error:', event.target.error);
                reject(event.target.error);
            };
        });
    } catch (error) {
        console.error('Error updating bill:', error);
        throw error;
    }
}

    async deleteBill(id) {
        try {
            const db = await this.getDatabase();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction([STORE_NAME], 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.delete(id);

                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('Error deleting bill:', error);
            throw error;
        }
    }

    async searchBills(criteria) {
        try {
            const bills = await this.getAllBills();
            return bills.filter(bill => {
                const matchesCustomer = !criteria.customerName || 
                    bill.customerName.toLowerCase().includes(criteria.customerName.toLowerCase());
                const matchesVehicle = !criteria.vehicleNumber || 
                    bill.vehicleNumber.toLowerCase().includes(criteria.vehicleNumber.toLowerCase());
                const matchesDate = !criteria.date || bill.date === criteria.date;
                return matchesCustomer && matchesVehicle && matchesDate;
            });
        } catch (error) {
            console.error('Error searching bills:', error);
            throw error;
        }
    }
}

// Initialize billing system
const billingSystem = new BillingDatabase();

// UI Functions
function displayBills(bills, page = 1, pageSize = PAGE_SIZE) {
    const tableBody = document.getElementById('billsTableBody');
    if (!tableBody) return;

    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    const paginatedBills = bills.slice(start, end);
    currentPage = page;
    tableBody.innerHTML = '';

    console.log('Displaying bills with decimal precision:', paginatedBills.length);
    
    // Update results count
    const resultsCount = document.getElementById('resultsCount');
    if (resultsCount) {
        const totalBills = currentBillsData.length;
        const searchTerm = document.getElementById('unifiedSearch')?.value || '';
        const dateFilterType = document.getElementById('dateFilterType')?.value || 'all';
        
        if (searchTerm || dateFilterType !== 'all') {
            resultsCount.textContent = `Found ${bills.length} bill${bills.length !== 1 ? 's' : ''} (filtered from ${totalBills} total)`;
        } else {
            resultsCount.textContent = `Showing all ${totalBills} bill${totalBills !== 1 ? 's' : ''}`;
        }
    }
    
    paginatedBills.forEach((bill) => {
        const row = document.createElement('tr');

        // ✅ Calculate labor total from all 3 groups
        const laborTotal =
            (bill.laborItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0) +
            (bill.outsideLatheItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0) +
            (bill.tinkerPaintItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0);

        // Service cost
        const serviceCost = bill.products?.reduce((sum, product) => 
            sum + (Number(product.total) || 0), 0) || 0;

        // Final total
        const discount = Number(bill.discount) || 0;
        const totalAmount = laborTotal + serviceCost - discount;
        
        row.classList.add('hover:bg-gray-50');
        row.innerHTML = `
            <td class="px-4 py-2 border-b">${bill.id}</td>
            <td class="px-4 py-2 border-b">${formatDate(bill.date)}</td>
            <td class="px-4 py-2 border-b">${bill.customerName}</td>
            <td class="px-4 py-2 border-b">${bill.vehicleNumber}</td>
            <td class="px-4 py-2 border-b">${bill.model || '-'}</td>
            <td class="px-4 py-2 border-b">${bill.km}</td>
            <td class="px-4 py-2 border-b">${Number(bill.discount || 0).toFixed(2)}</td>
            <td class="px-4 py-2 border-b">₹${laborTotal.toFixed(2)}</td>
            <td class="px-4 py-2 border-b">₹${(serviceCost || 0).toFixed(2)}</td>
            <td class="px-4 py-2 border-b">₹${totalAmount.toFixed(2)}</td>
            <td class="px-4 py-2 border-b">${bill.remarks || '-'}</td>
            <td class="px-4 py-2 border-b">
                <div class="flex gap-2 justify-end">
                    <button class="btn btn-primary btn-sm flex items-center gap-1" onclick="handlePDFGeneration(${bill.id})">
                        <i class="fas fa-file-pdf"></i> PDF
                    </button>
                    <button class="btn btn-secondary btn-sm flex items-center gap-1" onclick="openEditModal(${bill.id})">
                        <i class="fas fa-edit"></i> 
                    </button>
                    <button class="btn btn-danger btn-sm flex items-center gap-1" onclick="openDeleteModal(${bill.id})">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </td>
        `;
        tableBody.appendChild(row);
    });

    const totalPages = Math.ceil(bills.length / pageSize);
    updateSummary(bills);
    toggleEmptyState(bills.length === 0);

    const pageInfo = document.getElementById('pageInfo');
    if (pageInfo) {
        pageInfo.textContent = `Page ${page} of ${totalPages}`;
    }

    const prevBtn = document.getElementById('prevBtn');
    if (prevBtn) prevBtn.disabled = page <= 1;

    const nextBtn = document.getElementById('nextBtn');
    if (nextBtn) nextBtn.disabled = page >= totalPages;
}
// ✅ LOAD AND DISPLAY ALL BILLS (with optional page)
async function loadAndDisplayBills(page = 1) {
    try {
        showLoading();
        const bills = await billingSystem.getAllBills();
        currentBillsData = [...bills]; // For pagination & filtering
        window._allBillsData = [...bills]; // Original dataset for filtering

        // Check if filters are active
        const unifiedSearch = document.getElementById('unifiedSearch')?.value.trim().toLowerCase() || '';
        const dateFilterType = document.getElementById('dateFilterType')?.value || 'all';

        if (unifiedSearch || dateFilterType !== 'all') {
            // Re-apply filters using existing logic
            applyUnifiedSearch();
        } else {
            // Show all bills
            displayBills(bills, page, PAGE_SIZE);
        }
    } catch (error) {
        console.error('❌ Failed to load bills:', error);
        showError('Unable to load bills. Please refresh the page.');
        toggleEmptyState(true);
    } finally {
        hideLoading();
    }
}
// Event Handlers
async function handleCreateBill(event) {
    event.preventDefault();
    showLoading();

    // ✅ Fix 1: Use correct button ID (your HTML uses 'submitBtn')
    const submitButton = document.getElementById('submitBtn');
    if (submitButton) submitButton.disabled = true;

    try {
        // Products
        const productRows = document.querySelectorAll('#productTable tbody tr');
        if (productRows.length === 0) throw new Error("No products added!");
        const products = Array.from(productRows).map(row => ({
            particulars: row.querySelector('input[name="particulars[]"]')?.value || "",
            quantity: parseFloat(row.querySelector('input[name="quantity[]"]')?.value) || 0,
            price: parseFloat(row.querySelector('input[name="price[]"]')?.value) || 0,
            total: parseFloat(row.querySelector('input[name="total[]"]')?.value) || 0,
            serialNo: (() => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })()
        }));

        // Labor
        const laborRows = document.querySelectorAll('#laborTable tbody tr');
        const laborItems = Array.from(laborRows).map(row => ({
            particulars: row.querySelector('input[name="laborParticulars[]"]')?.value || "",
            price: parseFloat(row.querySelector('input[name="laborPrice[]"]')?.value) || 0,
            serialNo: (() => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })()
        }));

        // ✅ Outside & Lathe Work
        const outsideRows = document.querySelectorAll('#outsideLatheTable tbody tr');
        const outsideLatheItems = Array.from(outsideRows).map(row => ({
            particulars: row.querySelector('input[name="outsideLatheParticulars[]"]')?.value || "",
            price: parseFloat(row.querySelector('input[name="outsideLathePrice[]"]')?.value) || 0,
            serialNo: (() => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })()
        }));

        // ✅ Tinkering & Painting
        const tinkerRows = document.querySelectorAll('#tinkerPaintTable tbody tr');
        const tinkerPaintItems = Array.from(tinkerRows).map(row => ({
            particulars: row.querySelector('input[name="tinkerPaintParticulars[]"]')?.value || "",
            price: parseFloat(row.querySelector('input[name="tinkerPaintPrice[]"]')?.value) || 0,
            serialNo: (() => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })()
        }));

        // Totals
        const laborTotal =
            laborItems.reduce((sum, item) => sum + item.price, 0) +
            outsideLatheItems.reduce((sum, item) => sum + item.price, 0) +
            tinkerPaintItems.reduce((sum, item) => sum + item.price, 0);
        const serviceCost = products.reduce((sum, product) => sum + product.total, 0);
        const discount = parseFloat(document.getElementById('discount')?.value) || 0;
        const totalAmount = laborTotal + serviceCost - discount;

        const billData = {
            customerName: document.getElementById('customerName')?.value || "",
            vehicleNumber: document.getElementById('vehicleNumber')?.value.toUpperCase() || "",
            model: document.getElementById('model')?.value || "",
            km: parseFloat(document.getElementById('km')?.value) || 0,
            products: products,
            laborItems: laborItems,
            outsideLatheItems: outsideLatheItems,
            tinkerPaintItems: tinkerPaintItems,
            laborTotal: laborTotal,
            laborCharges: laborTotal,
            serviceCost: serviceCost,
            discount: discount,
            totalAmount: totalAmount,
            date: document.getElementById('date')?.value || "",
            remarks: document.getElementById('remarks')?.value || "",
        };

        console.log("📤 Saving Bill Data:", billData);
        
        // ✅ Fix 2: Save ONCE and capture the ID
        const newBillId = await billingSystem.addBill(billData);
        console.log("✅ Bill saved with ID:", newBillId);

        // ✅ Fetch the ACTUAL saved bill
        const savedBill = await billingSystem.getBillById(newBillId);
        if (!savedBill) {
            throw new Error("Failed to retrieve saved bill");
        }

        // ✅ Generate PDF
        await generatePDF(savedBill);
        showSuccess('Bill created successfully! PDF downloaded.');

        // ✅ Redirect ONLY after success
        setTimeout(() => {
            window.location.href = 'view_bills.html';
        }, 1500);

    } catch (error) {
        console.error('Error creating bill:', error);
        showError(error.message || 'Error creating bill. Please try again.');
        // ❌ No redirect on error!
    } finally {
        hideLoading();
        if (submitButton) submitButton.disabled = false;
    }
}

// Summary Functions
function updateSummary(bills) {
    if (!bills || bills.length === 0) {
        console.warn("⚠️ No bills found for summary update.");
        return;
    }

    let totalRevenue = 0;
    let laborTotal = 0;
    let serviceTotal = 0;
    let totalDiscount = 0;

    bills.forEach(bill => {
        const laborCharges =
            (bill.laborItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0) +
            (bill.outsideLatheItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0) +
            (bill.tinkerPaintItems?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0);

        const serviceCost = bill.products?.reduce((sum, product) =>
            sum + (Number(product.total) || 0), 0) || 0;

        const discount = Number(bill.discount) || 0;

        laborTotal += laborCharges;
        serviceTotal += serviceCost;
        totalDiscount += discount;
        totalRevenue += (laborCharges + serviceCost - discount);
    });

    const totalBills = bills.length;
    const customers = new Set(bills.map(bill => bill.vehicleNumber.trim().toUpperCase())).size;

    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth();

    const monthlyRevenue = bills.reduce((sum, bill) => {
        const billDate = new Date(bill.date);
        return billDate.getMonth() === currentMonth && billDate.getFullYear() === currentYear
            ? sum + bill.totalAmount
            : sum;
    }, 0);

    const yearlyRevenue = bills.reduce((sum, bill) => {
        const billDate = new Date(bill.date);
        return billDate.getFullYear() === currentYear
            ? sum + bill.totalAmount
            : sum;
    }, 0);

    console.log("🔄 Updating Summary UI...", { totalRevenue, laborTotal, serviceTotal, totalDiscount });

    // Update summary elements if they exist
    const elements = {
        totalRevenue: document.getElementById('totalRevenue'),
        monthlyRevenue: document.getElementById('monthlyRevenue'),
        yearlyRevenue: document.getElementById('yearlyRevenue'),
        totalCustomers: document.getElementById('totalCustomers'),
        totalBills: document.getElementById('totalBills')
    };

    if (elements.totalRevenue) elements.totalRevenue.textContent = totalRevenue.toFixed(2);
    if (elements.monthlyRevenue) elements.monthlyRevenue.textContent = monthlyRevenue.toFixed(2);
    if (elements.yearlyRevenue) elements.yearlyRevenue.textContent = yearlyRevenue.toFixed(2);
    if (elements.totalCustomers) elements.totalCustomers.textContent = customers;
    if (elements.totalBills) elements.totalBills.textContent = totalBills;
}

//error handling
function safeNumberConvert(value) {
    return Number(value) || 0;
}

function updateDashboardValue(id, value) {
    const element = document.getElementById(id);
    if (element) {
        const safeValue = safeNumberConvert(value);
        element.textContent = safeValue.toFixed(2);
    }
}

// Pagination Functions
function updatePagination(totalItems, currentPage) {
    const totalPages = Math.ceil(totalItems / PAGE_SIZE);
    
    const elements = {
        pageInfo: document.getElementById('pageInfo'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn')
    };

    if (elements.pageInfo) {
        elements.pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;
    }
    if (elements.prevBtn) {
        elements.prevBtn.disabled = currentPage <= 1;
        elements.prevBtn.onclick = () => {
            if (currentPage > 1) {
                currentPage--;
                loadAndDisplayBills(currentPage);
            }
        };
    }
    if (elements.nextBtn) {
        elements.nextBtn.disabled = currentPage >= totalPages;
        elements.nextBtn.onclick = () => {
            if (currentPage < totalPages) {
                currentPage++;
                loadAndDisplayBills(currentPage);
            }
        };
    }
}



function formatCurrency(amount) {
    return `₹${parseFloat(amount || 0).toFixed(2)}`;
}

function updateDisplayValues() {
    const laborCharges = parseFloat(document.getElementById('laborCharges')?.value || 0);
    const serviceCost = parseFloat(document.getElementById('grandTotal')?.value || 0);
    const outsideLatheCharges = parseFloat(document.getElementById('outsideLatheCharges')?.value || 0);
    const tinkerPaintCharges = parseFloat(document.getElementById('tinkerPaintCharges')?.value || 0);
    const discount = parseFloat(document.getElementById('discount')?.value || 0);

    // ✅ Add everything together
    const total = Math.max((laborCharges + serviceCost + outsideLatheCharges + tinkerPaintCharges) - discount, 0);

    // Update display elements
    const displayElements = {
        laborCharges: document.getElementById('displayLaborCharges'),
        serviceCost: document.getElementById('displayServiceCharges'),
        outsideLatheCharges: document.getElementById('displayOutsideLatheCharges'),
        tinkerPaintCharges: document.getElementById('displayTinkerPaintCharges'),
        discount: document.getElementById('displayDiscount'),
        totalAmount: document.getElementById('totalAmount')
    };

    if (displayElements.laborCharges) {
        displayElements.laborCharges.textContent = laborCharges.toFixed(2);
    }
    if (displayElements.serviceCost) {
        displayElements.serviceCost.textContent = serviceCost.toFixed(2);
    }
    if (displayElements.outsideLatheCharges) {
        displayElements.outsideLatheCharges.textContent = outsideLatheCharges.toFixed(2);
    }
    if (displayElements.tinkerPaintCharges) {
        displayElements.tinkerPaintCharges.textContent = tinkerPaintCharges.toFixed(2);
    }
    if (displayElements.discount) {
        displayElements.discount.textContent = discount.toFixed(2);
    }
    if (displayElements.totalAmount) {
        displayElements.totalAmount.textContent = total.toFixed(2);
    }

    return total;
}

// Modal Functions
function openEditModal(billId) {
    console.log('Opening edit modal for bill:', billId);
    const bill = currentBillsData.find(b => b.id === billId);
    if (!bill) {
        console.error('Bill not found:', billId);
        return;
    }

    console.log("🎯 Bill Data Before Editing:", bill);

    const modal = document.getElementById('editModal');
    if (!modal) {
        console.error('Edit modal not found');
        return;
    }

    // Populate the form fields
    document.getElementById('editBillId').value = bill.id;
    document.getElementById('editCustomerName').value = bill.customerName;
    document.getElementById('editVehicleNumber').value = bill.vehicleNumber;
    document.getElementById('editModel').value = bill.model || '';
    document.getElementById('editKilometer').value = bill.km || '';
    document.getElementById('editDate').value = bill.date;
    document.getElementById('editRemarks').value = bill.remarks || '';
    document.getElementById('editDiscount').value = bill.discount || 0;
    document.getElementById('editLaborCharges').value = bill.laborTotal || 0;
    document.getElementById('editServiceCharges').value = bill.serviceCost || 0;
    document.getElementById('editTotalAmount').value = bill.totalAmount || 0;


            // Populate labor items
        const editLaborTable = document.getElementById('editLaborTable').querySelector('tbody');
        editLaborTable.innerHTML = '';
        if (bill.laborItems && bill.laborItems.length > 0) {
            bill.laborItems.forEach((item) => {
                console.log("📌 Adding Labor Item to Modal:", item);
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${item.serialNo}</td>
                    <td><input type="text" class="form-control" name="editLaborParticulars[]" value="${item.particulars}" required></td>
                    <td><input type="number" class="form-control edit-labor-price" name="editLaborPrice[]" value="${item.price}" min="0" step="0.01" required></td>
                    <td><button type="button" class="btn btn-danger remove-edit-labor-row">Remove</button></td>
                `;
                editLaborTable.appendChild(row);
            });
        } else {
            console.warn("⚠️ No labor items found for this bill.");
        }



    // Populate products table
    const editProductTable = document.getElementById('ProductTable').querySelector('tbody');
    editProductTable.innerHTML = '';
    if (bill.products && bill.products.length > 0) {
        bill.products.forEach((product) => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${product.serialNo}</td>
                <td><input type="text" class="form-control" name="editParticulars[]" value="${product.particulars}" required></td>
                <td><input type="number" class="form-control qty" name="editQuantity[]" value="${product.quantity}" min="0.01" step="0.01" required></td>
                <td><input type="number" class="form-control price" name="editPrice[]" value="${product.price}" min="0" step="0.01" required></td>
                <td><input type="text" class="form-control total" name="editTotal[]" value="${product.total}" readonly></td>
                <td><button type="button" class="btn btn-danger remove-row">Remove</button></td>
            `;
            editProductTable.appendChild(row);
        });
    }


    initializeEditCalculations();
    calculateEditLaborTotal(); // Initialize totals

    initializeEditLaborTable();

    modal.style.display = 'block'; // Ensure modal is displayed
    console.log('Modal should now be visible');
}

function initializeEditLaborTable() {
    const editLaborTable = document.getElementById('editLaborTable');
    const addLaborRowBtn = document.getElementById('editAddLaborRow');

    if (!editLaborTable || !addLaborRowBtn) return;

    function updateEditLaborTotal() {
        let total = 0;
        editLaborTable.querySelectorAll('tbody tr').forEach(row => {
            total += parseFloat(row.querySelector('.edit-labor-price').value) || 0;
        });
        document.getElementById('editLaborCharges').value = total.toFixed(2);
        calculateEditGrandTotal();
    }

    // Add row
    addLaborRowBtn.addEventListener('click', () => {
        const existingRows = editLaborTable.querySelectorAll('tbody tr');
        const maxSerialNo = existingRows.length > 0 ? 
            Math.max(...Array.from(existingRows).map(row => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })) : 0;
        const newSerialNo = maxSerialNo + 1;
        
        const newRow = document.createElement('tr');
        newRow.innerHTML = `
            <td>${newSerialNo}</td>
            <td><input type="text" class="form-control" name="editLaborParticulars[]"></td>
            <td><input type="number" class="form-control edit-labor-price" name="editLaborPrice[]" min="0" step="0.01" value="0"></td>
            <td><button type="button" class="btn btn-danger remove-edit-labor-row">Remove</button></td>
        `;
        editLaborTable.querySelector('tbody').appendChild(newRow);
        updateEditLaborTotal();
    });

    // Event listeners
    editLaborTable.addEventListener('input', (e) => {
        if (e.target.classList.contains('edit-labor-price')) {
            updateEditLaborTotal();
        }
    });

    editLaborTable.addEventListener('click', (e) => {
        if (e.target.classList.contains('remove-edit-labor-row')) {
            e.target.closest('tr').remove();
            // No need to renumber rows - serial numbers are preserved
            updateEditLaborTotal();
        }
    });
}
/////////////////////////////////////////////////////////////////////////////////////////////////////
// Initialize Outside & Lathe Work Table
function initializeOutsideLatheTable() {
    const outsideTable = document.getElementById("outsideLatheTable");
    const addOutsideRowButton = document.getElementById("addOutsideLatheRow");

    if (!outsideTable || !addOutsideRowButton) return;

    function calculateOutsideTotal() {
        let total = 0;
        outsideTable.querySelectorAll("tbody tr").forEach(row => {
            total += parseFloat(row.querySelector(".outside-lathe-price").value) || 0;
        });
        document.getElementById("outsideLatheCharges").value = total.toFixed(2);
updateDisplayValues();

        calculateTotal();
    }

    addOutsideRowButton.addEventListener("click", () => {
        const rows = outsideTable.querySelectorAll("tbody tr");
        const newSerialNo = rows.length + 1;
        const newRow = document.createElement("tr");
        newRow.innerHTML = `
            <td>${newSerialNo}</td>
            <td><input type="text" class="form-control" name="outsideLatheParticulars[]" placeholder="Enter work details"></td>
            <td><input type="number" class="form-control outside-lathe-price" name="outsideLathePrice[]" min="0" step="0.01" value="0"></td>
            <td><button type="button" class="btn btn-danger remove-outside-lathe-row">Remove</button></td>
        `;
        outsideTable.querySelector("tbody").appendChild(newRow);
        calculateOutsideTotal();
    });

    outsideTable.addEventListener("input", (e) => {
        if (e.target.classList.contains("outside-lathe-price")) {
            calculateOutsideTotal();
        }
    });

    outsideTable.addEventListener("click", (e) => {
        if (e.target.classList.contains("remove-outside-lathe-row")) {
            e.target.closest("tr").remove();
            calculateOutsideTotal();
        }
    });
}

/////////////////////////////////////////////////////////////////////////////////////////////////////
// Initialize Tinkering & Painting Table
function initializeTinkerPaintTable() {
    const tinkerTable = document.getElementById("tinkerPaintTable");
    const addTinkerRowButton = document.getElementById("addTinkerPaintRow");

    if (!tinkerTable || !addTinkerRowButton) return;

    function calculateTinkerTotal() {
        let total = 0;
        tinkerTable.querySelectorAll("tbody tr").forEach(row => {
            total += parseFloat(row.querySelector(".tinker-paint-price").value) || 0;
        });
        document.getElementById("tinkerPaintCharges").value = total.toFixed(2);
updateDisplayValues();

        calculateTotal();
    }

    addTinkerRowButton.addEventListener("click", () => {
        const rows = tinkerTable.querySelectorAll("tbody tr");
        const newSerialNo = rows.length + 1;
        const newRow = document.createElement("tr");
        newRow.innerHTML = `
            <td>${newSerialNo}</td>
            <td><input type="text" class="form-control" name="tinkerPaintParticulars[]" placeholder="Enter work details"></td>
            <td><input type="number" class="form-control tinker-paint-price" name="tinkerPaintPrice[]" min="0" step="0.01" value="0"></td>
            <td><button type="button" class="btn btn-danger remove-tinker-paint-row">Remove</button></td>
        `;
        tinkerTable.querySelector("tbody").appendChild(newRow);
        calculateTinkerTotal();
    });

    tinkerTable.addEventListener("input", (e) => {
        if (e.target.classList.contains("tinker-paint-price")) {
            calculateTinkerTotal();
        }
    });

    tinkerTable.addEventListener("click", (e) => {
        if (e.target.classList.contains("remove-tinker-paint-row")) {
            e.target.closest("tr").remove();
            calculateTinkerTotal();
        }
    });
}



function closeEditModal() {
    const modal = document.getElementById('editModal');
    if (modal) modal.style.display = 'none';
}

function openDeleteModal(id) {
    billToDelete = id;
    const modal = document.getElementById('deleteModal');
    if (modal) {
        modal.style.display = 'block';
    };
}

function closeDeleteModal() {
    const modal = document.getElementById('deleteModal');
    if (modal) {
        modal.style.display = 'none';
    }
}

async function confirmDelete() {
    if (billToDelete === null) {
        console.error('No bill selected for deletion');
        return;
    }

    try {
        console.log(`Attempting to delete bill ID: ${billToDelete}`);
        await billingSystem.deleteBill(billToDelete);
        console.log('Bill deleted successfully');
        await loadAndDisplayBills(currentPage);
        closeDeleteModal();
    } catch (error) {
        console.error('Deletion failed:', error);
        alert(`Deletion failed: ${error.message}`);
    }
}

// Calculation Functions
function calculateTotal() {
    const laborCharges = parseFloat(document.getElementById('laborCharges')?.value) || 0;
    const serviceCost = parseFloat(document.getElementById('grandTotal')?.value) || 0;
    const discount = parseFloat(document.getElementById('discount')?.value || 0);
    const total = Math.max((laborCharges + serviceCost), 0);

    updateDisplayValues();

    const elements = {
        totalAmount: document.getElementById('totalAmount'),
        displayLaborCharges: document.getElementById('displayLaborCharges'),
        displayServiceCharges: document.getElementById('displayServiceCharges'),
        displayDiscount: document.getElementById('displayDiscount')
    };

    if (elements.totalAmount) elements.totalAmount.textContent = total.toFixed(2);
    if (elements.displayLaborCharges) elements.displayLaborCharges.textContent = laborCharges.toFixed(2);
    if (elements.displayServiceCharges) elements.displayServiceCharges.textContent = serviceCost.toFixed(2);
    if (elements.displayDiscount) elements.displayDiscount.textContent = discount.toFixed(2);
    
    return total;
}
///////////////////////////////////////////////////////////////////////////////////////////////////////////
function initializeLaborTable() {
    const laborTable = document.getElementById("laborTable");
    const addLaborRowButton = document.getElementById("addLaborRow");
    const laborChargesInput = document.getElementById("laborCharges");

    if (!laborTable || !addLaborRowButton) return;

    function calculateLaborTotal() {
        let totalLabor = 0;
        const rows = laborTable.querySelectorAll("tbody tr");
        rows.forEach(row => {
            totalLabor += parseFloat(row.querySelector(".labor-price").value) || 0;
        });
        laborChargesInput.value = totalLabor.toFixed(2);
        calculateTotal();
    }

    addLaborRowButton.addEventListener("click", function() {
        const existingRows = laborTable.querySelectorAll("tbody tr");
        const maxSerialNo = existingRows.length > 0 ? 
            Math.max(...Array.from(existingRows).map(row => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })) : 0;
        const newSerialNo = maxSerialNo + 1;
        
        const newRow = document.createElement("tr");
        newRow.innerHTML = `
            <td>${newSerialNo}</td>
            <td><input type="text" class="form-control" name="laborParticulars[]" placeholder="Labor description"></td>
            <td><input type="number" class="form-control labor-price" name="laborPrice[]" placeholder="Price" min="0" step="0.01" value="0"></td>
            <td><button type="button" class="btn btn-danger remove-labor-row">Remove</button></td>
        `;
        laborTable.querySelector("tbody").appendChild(newRow);
        calculateLaborTotal();
    });

    laborTable.addEventListener("input", (e) => {
        if (e.target.classList.contains("labor-price")) {
            calculateLaborTotal();
        }
    });

    laborTable.addEventListener("click", (e) => {
        if (e.target.classList.contains("remove-labor-row")) {
            e.target.closest("tr").remove();
            // No need to renumber rows - serial numbers are preserved
            calculateLaborTotal();
        }
    });

    return laborTable;
}
/////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
//editcaluclatetotal-------new one fuck yaa/////////////////////////////////////////////////
// Calculation Functions for Edit Form
function calculateEditTotal(row) {
    const qty = parseFloat(row.querySelector('.qty').value) || 0;
    const price = parseFloat(row.querySelector('.price').value) || 0;
    const total = row.querySelector('.total');
    const rowTotal = qty * price;
    total.value = rowTotal.toFixed(2);
    calculateEditServiceCost();
}

function calculateEditServiceCost() {
    const editProductTable = document.getElementById('editProductTable');
    let serviceCost = 0;
    
    if (editProductTable) {
        const rows = editProductTable.querySelectorAll('tbody tr');
        rows.forEach(row => {
            serviceCost += parseFloat(row.querySelector('.total').value) || 0;
        });
    }
    
    const editServiceCharges = document.getElementById('editServiceCharges');
    if (editServiceCharges) {
        editServiceCharges.value = serviceCost.toFixed(2);
    }
    calculateEditGrandTotal();
}

// Update the editModal calculation functions
function calculateEditLaborTotal() {
    let total = 0;
    const laborRows = document.querySelectorAll('#editLaborTable tbody tr');
    laborRows.forEach(row => {
        total += parseFloat(row.querySelector('input[name="editLaborPrice[]"]').value) || 0;
    });
    
    const laborChargesInput = document.getElementById('editLaborCharges');
    if (laborChargesInput) {
        laborChargesInput.value = total.toFixed(2);
    }
    calculateEditGrandTotal();
}

function calculateEditGrandTotal() {
    const laborCharges = parseFloat(document.getElementById('editLaborCharges').value) || 0;
    const serviceCost = parseFloat(document.getElementById('editServiceCharges').value) || 0;
    const discount = parseFloat(document.getElementById('editDiscount').value) || 0;
    const total = Math.max(laborCharges + serviceCost - discount, 0);
    
    const totalAmount = document.getElementById('editTotalAmount');
    if (totalAmount) {
        totalAmount.value = total.toFixed(2);
    }
}

// Update the openEditModal function to initialize calculations
function initializeEditCalculations() {
    const editLaborTable = document.getElementById('editLaborTable');
    if (editLaborTable) {
        editLaborTable.addEventListener('input', (e) => {
            if (e.target.classList.contains('edit-labor-price')) {
                calculateEditLaborTotal();
            }
        });
    }

    const editDiscountInput = document.getElementById('editDiscount');
    if (editDiscountInput) {
        editDiscountInput.addEventListener('input', calculateEditGrandTotal);
    }
}
//////////////////////////////////

// Handle PDF generation by bill ID
async function handlePDFGeneration(billId) {
    try {
        showLoading();
        console.log('📄 Fetching bill for PDF generation:', billId);
        
        const bill = await billingSystem.getBillById(billId);
        if (!bill) {
            throw new Error('Bill not found');
        }
        
        console.log('📄 Bill fetched successfully, generating PDF...');
        await generatePDF(bill);
        
    } catch (error) {
        console.error('Error in handlePDFGeneration:', error);
        showError('Error generating PDF. Please try again.');
    } finally {
        hideLoading();
    }
}

// Enhanced PDF generation with better styling and structure
async function generatePDF(bill) {
    try {
        // Validate bill data
        if (!bill || !bill.id) {
            throw new Error('Invalid bill data');
        }
        
        const { jsPDF } = window.jspdf;
        if (!jsPDF) {
            throw new Error('jsPDF library not loaded');
        }
        
        const doc = new jsPDF();
        
        // Set default font and color
        doc.setFont('times', 'normal');
        doc.setTextColor(0, 0, 0);
        
        // Company Header Section
        doc.setFontSize(24);
        const img = new Image();
        img.src = 'JOY.png';
        img.onload = function() {
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const imgData = canvas.toDataURL('image/png');
            doc.addImage(imgData, 'PNG', 90, 10, 20, 20);
        };
        
        // Add company details
        doc.setFontSize(10);
        doc.addImage('JOY.png', 'PNG', 5, -10, 50, 50);
        doc.setFont('times', 'bold');
        doc.setCharSpace(0.3); // Increase letter spacing
        doc.text('We Undertake Tinkering, Painting, Mechanical, A/C Electrical Work', 50, 11, { align: 'left', lineHeightFactor: 1.5 });
        doc.setFont('times', 'normal'); // Reset font to normal after bold text  
        doc.text('Flat No. 10, Michaels Street, Annai Nagar, Mohan Garden, Korattur, Chennai-76', 50, 16, { align: 'left', lineHeightFactor: 1.5 });
        doc.text('Phone: 90946 22666  , 97908 86669  ', 50, 21, { align: 'left', lineHeightFactor: 1.5 });
        doc.setCharSpace(0); // Reset letter spacing
        
        // Add horizontal line
        doc.setLineWidth(0.3);
        doc.line(10, 25, 200, 25);
        
        // Bill Header
        doc.setFontSize(11);
        doc.setFont('times', 'bold');
        doc.text('SERVICE BILL', 105, 30, { align: 'center' });
        
        // Bill Information Section
        doc.setFontSize(10);
        doc.text(`Bill No: ${bill.id}`, 10, 35);
        doc.text(`Date: ${formatDate(bill.date)}`, 175, 35);         
        // Customer Information Section
        const customerInfo = [
            ['Customer Details:', ''],
            ['Name:', bill.customerName],
            ['Vehicle No:', bill.vehicleNumber],
            ['Model:', bill.model || 'N/A'],
            ['Kilometers:', bill.km ? bill.km.toString() : 'N/A']
        ];
        
        doc.autoTable({
            startY: 40,
            head: [],
            body: customerInfo,
            theme: 'plain',
            margin: { left: 10 },
            tableWidth: 90,
            styles: { fontSize: 10, cellPadding: 0.5 }
        });

        
        // Service Details Section
        const serviceDetails = [
            ['Service Details', 'Amount'],
            ['Product Cost', `${bill.serviceCost.toFixed(2)}`],
            ['Labor Charges', `${bill.laborTotal.toFixed(2)}`],
            ['Total Amount', `${bill.totalAmount.toFixed(2)}`]
        ];
        
        doc.autoTable({
            startY: doc.autoTable.previous.finalY + 5,
            head: [['Description', 'Amount(Rs)']],
            body: serviceDetails.slice(1),
            theme: 'striped',
            headStyles: { fillColor: [71, 71, 71] },
            margin: { left: 10, right: 10 },
            styles: { fontSize: 8 }
        });

        const productDetails = [
            ['S.No', 'Particulars', 'Qty/Lt', 'Price(Rs)', 'Total(Rs)']
        ];

        if (bill.products && bill.products.length > 0) {
            bill.products.forEach((product, index) => {
                productDetails.push([
                    (product.serialNo || (index + 1)).toString(),
                    product.particulars || '',
                    (product.quantity || 0).toFixed(2),
                    `${(product.price || 0).toFixed(2)}`,
                    `${(product.total || 0).toFixed(2)}`
                ]);
            });
        }

        // Products table with pagination support
        doc.autoTable({
            startY: doc.autoTable.previous.finalY + 5,
            head: [productDetails[0]],
            body: productDetails.slice(1),
            theme: 'grid',
            headStyles: { fillColor: [71, 71, 71] },
            margin: { left: 10, right: 10 },
            styles: { fontSize: 8 },
            pageBreak: 'auto',
            willDrawPage: function() {
                // Add header to each page
                doc.setFontSize(10);
                doc.setFont('times', 'bold');
                doc.text('JOY MOTORS', 105, 15, { align: 'center' });
                doc.setFont('times', 'normal');
                doc.setFontSize(8);
            }
        });
        
        // Labor table with pagination support
        const laborDetails = [
            ['S.No', 'Labor Particulars', 'Price(Rs)']
        ];
        if (bill.laborItems && bill.laborItems.length > 0) {
            bill.laborItems.forEach((item, index) => {
                laborDetails.push([
                    (item.serialNo || (index + 1)).toString(),
                    item.particulars || '',
                    `${(item.price || 0).toFixed(2)}`
                ]);
            });
        }

        doc.autoTable({
            startY: doc.autoTable.previous.finalY + 5,
            head: [laborDetails[0]],
            body: laborDetails.slice(1),
            theme: 'grid',
            headStyles: { fillColor: [71, 71, 71] },
            margin: { left: 10, right: 10 },
            styles: { fontSize: 8 },
            pageBreak: 'auto',
            willDrawPage: function() {
                // Add header to each page
                doc.setFontSize(10);
                doc.setFont('times', 'bold');
                doc.text('JOY MOTORS', 105, 15, { align: 'center' });
                doc.setFont('times', 'normal');
                doc.setFontSize(8);
            }
        });
        
    /////////////////////////////////////////////////////////////////////

        // Add Terms and Conditions with better overflow handling
        doc.setFontSize(9);
        const terms = [ 
            'Remarks', bill.remarks,
        ];

        let yPos = doc.autoTable.previous.finalY + 20;
        const pageWidth = doc.internal.pageSize.width - 20; // 10 margin on each side
        const pageHeight = doc.internal.pageSize.height;

        terms.forEach(term => {
            const splitText = doc.splitTextToSize(term, pageWidth);
            splitText.forEach(line => {
                // Check if we need a new page
                if (yPos > pageHeight - 40) { // 40 margin from bottom for footer
                    doc.addPage();
                    yPos = 30; // Reset y position for new page
                    
                    // Add header to new page
                    doc.setFontSize(10);
                    doc.setFont('times', 'bold');
                    doc.text('JOY MOTORS', 105, 15, { align: 'center' });
                    doc.setFont('times', 'normal');
                    doc.setFontSize(9);
                }
                doc.text(line, 10, yPos);
                yPos += 5;
            });
        });
        
        // Add footer
        doc.text('Seal & Signature',180, pageHeight - 30, { align: 'right' });
        doc.setFontSize(10);
        doc.text('Thank you for choosing Joy Motors!', 105, pageHeight - 20, { align: 'center' });
        doc.setFontSize(8);
        doc.text('This is a computer-generated document', 105, pageHeight - 15, { align: 'center' });
        
        // Save the PDF
        const fileName = `JOY_Service_Bill_${bill.id}_${bill.customerName.replace(/\s+/g, '_')}.pdf`;
        try {
            doc.save(fileName);
            showSuccess('PDF generated successfully!');
        } catch (saveError) {
            console.error('Error saving PDF:', saveError);
            showError('Error saving PDF file. Please try again.');
        }
    } catch (error) {
        console.error('Error generating PDF:', error);
        showError('Error generating PDF. Please try again.');
    }
}
document.addEventListener('DOMContentLoaded', () => {
  // --- Add Product Row ---
  const addRowBtn = document.getElementById('addRow');
  const productTable = document.getElementById('productTable').querySelector('tbody');

  if (addRowBtn && productTable) {
    addRowBtn.addEventListener('click', () => {
      const rowCount = productTable.querySelectorAll('tr').length;
      const newRow = document.createElement('tr');
      newRow.innerHTML = `
        <td>${rowCount + 1}</td>
        <td><input type="text" class="form-control" name="particulars[]" placeholder="Enter product name"></td>
        <td><input type="number" class="form-control qty" name="quantity[]" placeholder="Qty" min="0.01" step="0.01" value="1"></td>
        <td><input type="number" class="form-control price" name="price[]" placeholder="Price" min="0" step="0.01" value="0"></td>
        <td><input type="text" class="form-control total" name="total[]" readonly value="0"></td>
        <td><button type="button" class="btn btn-danger remove-row">Remove</button></td>
      `;
      productTable.appendChild(newRow);
    });
  }

  // --- Add Labor Row ---
  const addLaborBtn = document.getElementById('addLaborRow');
  const laborTable = document.getElementById('laborTable').querySelector('tbody');

  if (addLaborBtn && laborTable) {
    addLaborBtn.addEventListener('click', () => {
      const rowCount = laborTable.querySelectorAll('tr').length;
      const newRow = document.createElement('tr');
      newRow.innerHTML = `
        <td>${rowCount + 1}</td>
        <td><input type="text" class="form-control" name="laborParticulars[]" placeholder="Labor description" required></td>
        <td><input type="number" class="form-control labor-price" name="laborPrice[]" placeholder="Price" min="0" step="0.01" value="0" required></td>
        <td><button type="button" class="btn btn-danger remove-labor-row">Remove</button></td>
      `;
      laborTable.appendChild(newRow);
    });
  }
});

document.addEventListener('click', function(e) {
  if (e.target.classList.contains('remove-row')) {
    e.target.closest('tr').remove();
    calculateTotal();
  }
  if (e.target.classList.contains('remove-labor-row')) {
    e.target.closest('tr').remove();
    calculateTotal();
  }
});


// UI Helper Functions
function showLoading() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.style.display = 'flex';
}

function hideLoading() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.style.display = 'none';
}

function showError(message) {
    const container = document.getElementById('errorContainer');
    const text = document.getElementById('errorText');
    if (container && text) {
        text.textContent = message;
        container.style.display = 'block';
        setTimeout(() => {
            container.style.display = 'none';
        }, 5000);
    }
}
function showSuccess(message) {
    const container = document.getElementById('successContainer');
    const text = document.getElementById('successText');
    if (container) {
        if (text) text.textContent = message;
        container.style.display = 'block';
        setTimeout(() => {
            container.style.display = 'none';
        }, 3000);
    }
}

function toggleEmptyState(show) {
    const emptyState = document.getElementById('emptyState');
    const tableContainer = document.querySelector('.table-container table');
    if (emptyState && tableContainer) {
        emptyState.style.display = show ? 'flex' : 'none';
        tableContainer.style.display = show ? 'none' : 'table';
    }
}

// Filter Functions
function applyUnifiedSearch() {
    console.log('🔍 Applying unified search...');
    
    const searchTerm = document.getElementById('unifiedSearch')?.value.toLowerCase() || '';
    const dateFilterType = document.getElementById('dateFilterType')?.value || 'all';
    const startDate = document.getElementById('startDate')?.value || '';
    const endDate = document.getElementById('endDate')?.value || '';
    
    console.log('Search term:', searchTerm);
    console.log('Date filter type:', dateFilterType);
    console.log('Current bills data length:', currentBillsData?.length || 0);
    
    // Always filter from the original full dataset
    let filteredBills = window._allBillsData ? [...window._allBillsData] : [...currentBillsData];

    // If all filters are empty/default, show the full list
    if (!searchTerm.trim() && dateFilterType === 'all') {
        currentPage = 1;
        displayBills(filteredBills, currentPage);
        return;
    }

    // Apply text search
    if (searchTerm.trim()) {
        filteredBills = filteredBills.filter(bill => {
            const customerName = (bill.customerName || '').toLowerCase();
            const vehicleNumber = (bill.vehicleNumber || '').toLowerCase();
            const date = formatDate(bill.date).toLowerCase();
            
            const matches = customerName.includes(searchTerm) || 
                           vehicleNumber.includes(searchTerm) || 
                           date.includes(searchTerm);
            
            return matches;
        });
        console.log('After text filter:', filteredBills.length, 'bills');
    }

    // Apply date filter
    if (dateFilterType !== 'all') {
        filteredBills = filteredBills.filter(bill => {
            const billDate = new Date(bill.date);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            
            let matches = false;
            
            switch (dateFilterType) {
                case 'today':
                    matches = billDate.toDateString() === today.toDateString();
                    break;
                
                case 'yesterday':
                    const yesterday = new Date(today);
                    yesterday.setDate(yesterday.getDate() - 1);
                    matches = billDate.toDateString() === yesterday.toDateString();
                    break;
                
                case 'thisWeek':
                    const startOfWeek = new Date(today);
                    startOfWeek.setDate(today.getDate() - today.getDay());
                    const endOfWeek = new Date(startOfWeek);
                    endOfWeek.setDate(startOfWeek.getDate() + 6);
                    matches = billDate >= startOfWeek && billDate <= endOfWeek;
                    break;
                
                case 'lastWeek':
                    const lastWeekStart = new Date(today);
                    lastWeekStart.setDate(today.getDate() - today.getDay() - 7);
                    const lastWeekEnd = new Date(lastWeekStart);
                    lastWeekEnd.setDate(lastWeekStart.getDate() + 6);
                    matches = billDate >= lastWeekStart && billDate <= lastWeekEnd;
                    break;
                
                case 'thisMonth':
                    matches = billDate.getMonth() === today.getMonth() && 
                             billDate.getFullYear() === today.getFullYear();
                    break;
                
                case 'lastMonth':
                    const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
                    const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0);
                    matches = billDate >= lastMonth && billDate <= lastMonthEnd;
                    break;
                
                case 'thisYear':
                    matches = billDate.getFullYear() === today.getFullYear();
                    break;
                
                case 'lastYear':
                    matches = billDate.getFullYear() === today.getFullYear() - 1;
                    break;
                
                case 'custom':
                    if (startDate && endDate) {
                        const start = new Date(startDate);
                        const end = new Date(endDate);
                        end.setHours(23, 59, 59, 999); // Include the entire end date
                        matches = billDate >= start && billDate <= end;
                    } else {
                        matches = true;
                    }
                    break;
                
                default:
                    matches = true;
                    break;
            }
            
            return matches;
        });
        console.log('After date filter:', filteredBills.length, 'bills');
    }

    console.log('Final filtered bills:', filteredBills.length);
    currentPage = 1;
    displayBills(filteredBills, currentPage);
}

function resetFilters() {
    const unifiedSearch = document.getElementById('unifiedSearch');
    const dateFilterType = document.getElementById('dateFilterType');
    const startDate = document.getElementById('startDate');
    const endDate = document.getElementById('endDate');
    
    if (unifiedSearch) unifiedSearch.value = '';
    if (dateFilterType) dateFilterType.value = 'all';
    if (startDate) startDate.value = '';
    if (endDate) endDate.value = '';
    
    // Hide custom date range
    const customDateRange = document.getElementById('customDateRange');
    if (customDateRange) customDateRange.style.display = 'none';
    
    currentPage = 1;
    loadAndDisplayBills(currentPage);
}

function handleDateFilterChange() {
    const dateFilterType = document.getElementById('dateFilterType')?.value || 'all';
    const customDateRange = document.getElementById('customDateRange');
    
    if (customDateRange) {
        if (dateFilterType === 'custom') {
            customDateRange.style.display = 'flex';
        } else {
            customDateRange.style.display = 'none';
            // Clear custom date inputs when switching away from custom
            const startDate = document.getElementById('startDate');
            const endDate = document.getElementById('endDate');
            if (startDate) startDate.value = '';
            if (endDate) endDate.value = '';
        }
    }
    
    // Apply search immediately when date filter changes
    applyUnifiedSearch();
}

// Navigation Functions
function previousPage() {
    if (currentPage > 1) {
        currentPage--;
        loadAndDisplayBills(currentPage);
    }
}

function nextPage() {
    const totalPages = Math.ceil(currentBillsData.length / PAGE_SIZE);
    if (currentPage < totalPages) {
        currentPage++;
        loadAndDisplayBills(currentPage);
    }
}

// Confirmation Functions
async function confirmDelete() {
    if (billToDelete === null) return;

    console.log("Confirming deletion for bill ID:", billToDelete); // Debugging log
    showLoading();
    try {
        await billingSystem.deleteBill(billToDelete);
        console.log("Deletion successful"); // Debugging log
        await initializeDashboard();
        showSuccess('Bill deleted successfully!');
        closeDeleteModal();
        loadAndDisplayBills(currentPage);
    } catch (error) {
        console.error('Error deleting bill:', error);
        showError('Error deleting bill. Please try again.');
    } finally {
        hideLoading();
        billToDelete = null;
    }
}

async function initializeDashboard() {
    try {
        const bills = await billingSystem.getAllBills();
        console.log('Total bills:', bills.length);
        
        let totalRevenue = 0;
        let monthlyRevenue = 0;
        const currentDate = new Date();
        const currentMonth = currentDate.getMonth();
        const currentYear = currentDate.getFullYear();

        bills.forEach(bill => {
            const billAmount = Number(bill.totalAmount) || 0;
            const billDate = new Date(bill.date);

            console.log({
                billId: bill.id, 
                totalAmount: billAmount, 
                billDate: bill.date,
                isCurrentMonth: billDate.getMonth() === currentMonth && billDate.getFullYear() === currentYear
            });

            totalRevenue += billAmount;

            if (billDate.getMonth() === currentMonth && billDate.getFullYear() === currentYear) {
                monthlyRevenue += billAmount;
            }
        });

        console.log('Calculated Total Revenue:', totalRevenue);
        console.log('Calculated Monthly Revenue:', monthlyRevenue);

        // Update dashboard elements
        //  Ensure elements exist before setting values
        if (document.getElementById('totalRevenue')) {
            document.getElementById('totalRevenue').textContent = totalRevenue.toFixed(2);
        }
        if (document.getElementById('monthlyRevenue')) {
            document.getElementById('monthlyRevenue').textContent = monthlyRevenue.toFixed(2);
        }
        if (document.getElementById('totalCustomers')) {
            document.getElementById('totalCustomers').textContent = new Set(bills.map(bill => bill.vehicleNumber.trim().toUpperCase())).size;
        }
        if (document.getElementById('totalBills')) {
            document.getElementById('totalBills').textContent = bills.length;
        }
    } catch (error) {
        console.error('Dashboard initialization error:', error);
    }
}

async function loadDashboardStats() {
    try {
        const bills = await billingSystem.getAllBills();
        const totalRevenue = bills.reduce((sum, bill) => sum + bill.totalAmount, 0);
        const customers = new Set(bills.map(bill => bill.vehicleNumber.trim().toUpperCase())).size;
        
        const currentMonth = new Date().getMonth();
        const currentYear = new Date().getFullYear();
        const monthlyRevenue = bills.reduce((sum, bill) => {
            const billDate = new Date(bill.date);
            return billDate.getMonth() === currentMonth && 
                   billDate.getFullYear() === currentYear ? 
                   sum + bill.totalAmount : sum;
        }, 0);

        document.getElementById('totalRevenue').textContent = totalRevenue.toFixed(2);
        document.getElementById('monthlyRevenue').textContent = monthlyRevenue.toFixed(2);
        document.getElementById('totalCustomers').textContent = customers;
    } catch (error) {
        console.error('Error loading dashboard stats:', error);
    }
    if (document.querySelector('.dashboard-container')) {
        await initializeDashboard();
    }    
}

async function displayRecentBills() {
    try {
        const bills = await billingSystem.getAllBills();
        console.log('Total Bills:', bills.length); // Debug log

        // Get the 5 most recent bills (sorted by date)
        const recentBills = bills
            .sort((a, b) => new Date(b.date) - new Date(a.date))
            .slice(0, 5);
        
        console.log('Recent Bills:', recentBills); // Debug log
        
        const recentBillsContainer = document.getElementById('recentBillsTable');
        if (!recentBillsContainer) {
            console.error('Recent bills table container not found');
            return;
        }


        const tbody = recentBillsContainer.querySelector('tbody');
        if (!tbody) {
            console.error('Tbody not found in recent bills table');
            return;
        }

        tbody.innerHTML = '';

        if (recentBills.length === 0) {
            console.log('No recent bills to display');
        }
        
        recentBills.forEach(bill => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td class="px-4 py-2">${bill.id}</td>
                <td class="px-4 py-2">${formatDate(bill.date)}</td>
                <td class="px-4 py-2">${bill.km || 'N/A'}</td>
                <td class="px-4 py-2">${bill.customerName}</td>
                <td class="px-4 py-2">${bill.vehicleNumber}</td>
                <td class="px-4 py-2">₹${(bill.totalAmount || 0).toFixed(2)}</td>
                <td class="px-4 py-2">₹${(bill.laborCharges || 0).toFixed(2)}</td>
                <td class="px-4 py-2">₹${(bill.serviceCost || 0).toFixed(2)}</td>
                <td class="px-4 py-2">₹${(bill.discount || 0).toFixed(2)}</td>
                <td class="px-4 py-2">
                    <button class="btn btn-primary btn-sm" onclick="handlePDFGeneration(${bill.id})">
                        <i class="fas fa-file-pdf"></i>
                    </button>
                </td>
            `;
            tbody.appendChild(row);
        });

        // Show empty state if no recent bills
        const emptyState = document.getElementById('recentBillsEmpty');
        if (emptyState) {
            emptyState.style.display = recentBills.length === 0 ? 'block' : 'none';
        }

    } catch (error) {
        console.error('Error displaying recent bills:', error);
        showError('Error loading recent bills');
    }
}



//update
// First, define the initializeProductTable function BEFORE your DOMContentLoaded event listener
function initializeProductTable() {
    const productTable = document.getElementById("productTable");
    const addRowButton = document.getElementById("addRow");
    const discountInput = document.getElementById("discount");
    const serviceCostInput = document.getElementById("serviceCost");
    const grandTotalInput = document.getElementById("grandTotal");

    if (!productTable || !addRowButton) return;

    // Calculate row total
    function calculateRowTotal(row) {
        const qty = parseFloat(row.querySelector(".qty").value) || 0;
        const price = parseFloat(row.querySelector(".price").value) || 0;
        const total = row.querySelector(".total");
        const rowTotal = (qty * price);
        total.value = rowTotal.toFixed(2);
        calculateServiceCost();
    }

    // Calculate service cost
    function calculateServiceCost() {
        let serviceCost = 0;
        const rows = productTable.querySelectorAll("tbody tr");
        rows.forEach(row => {
            serviceCost += parseFloat(row.querySelector(".total").value) || 0;
        });
        serviceCostInput.value = serviceCost.toFixed(2);
        calculateGrandTotal();
    }

    // Calculate grand total
    function calculateGrandTotal() {
        const serviceCost = parseFloat(serviceCostInput.value) || 0;
        const discount = parseFloat(discountInput.value) || 0;
        const grandTotal = Math.max(serviceCost - discount, 0);
        grandTotalInput.value = grandTotal.toFixed(2);
    }

    // Add row functionality
    addRowButton.addEventListener("click", function() {
        const existingRows = productTable.querySelectorAll("tbody tr");
        const maxSerialNo = existingRows.length > 0 ? 
            Math.max(...Array.from(existingRows).map(row => {
                const serialNo = parseInt(row.cells[0].textContent);
                return isNaN(serialNo) ? 0 : serialNo;
            })) : 0;
        const newSerialNo = maxSerialNo + 1;
        
        const newRow = document.createElement("tr");
        newRow.innerHTML = `
            <td>${newSerialNo}</td>
            <td><input type="text" class="form-control" name="particulars[]" placeholder="Enter product name"></td>
            <td><input type="number" class="form-control qty" name="quantity[]" placeholder="Qty" min="0.01" step="0.01" value="1"></td>
            <td><input type="number" class="form-control price" name="price[]" placeholder="Price" min="0" step="0.01" value="0"></td>
            <td><input type="text" class="form-control total" name="total[]" readonly value="0"></td>
            <td><button type="button" class="btn btn-danger remove-row">Remove</button></td>
        `;
        productTable.querySelector("tbody").appendChild(newRow);
        calculateRowTotal(newRow);
    });

    // Event listeners for table
    productTable.addEventListener("input", function(e) {
        if (e.target.classList.contains("qty") || 
            e.target.classList.contains("price") || 
            e.target.classList.contains("labour")) {
            calculateRowTotal(e.target.closest("tr"));
        }
    });

    productTable.addEventListener("click", function(e) {
        if (e.target.classList.contains("remove-row")) {
            e.target.closest("tr").remove();
            // No need to renumber rows - serial numbers are preserved
            calculateServiceCost();
        }
    });

    // Update grand total when discount changes
    if (discountInput) {
        discountInput.addEventListener("input", calculateGrandTotal);
    }

    // Initialize calculations for existing rows
    const existingRows = productTable.querySelectorAll("tbody tr");
    existingRows.forEach(row => calculateRowTotal(row));
}

function setupCalculationListeners() {
    const inputFields = ['laborCharges', 'serviceCost', 'discount','outsideLatheCharges',
        'tinkerPaintCharges'];
    
    inputFields.forEach(fieldId => {
        const element = document.getElementById(fieldId);
        if (element) {
            element.addEventListener('input', () => {
                calculateTotal();
            });
        }
    });
}
//end update


// Event Listeners
document.addEventListener('DOMContentLoaded', async () => {  
    // Initialize billing system
    const bills = await billingSystem.getAllBills();
    
    // Run migration for existing bills that don't have serial numbers
    await billingSystem.migrateSerialNumbers();
    
    // Update dashboard if on dashboard page
    const dashboardContainer = document.querySelector('.dashboard-container');
    if (dashboardContainer) {
        const totalRevenue = bills.reduce((sum, bill) => sum + bill.totalAmount, 0);
        const totalBills = bills.length;
        const totalCustomers = new Set(bills.map(bill => bill.vehicleNumber.trim().toUpperCase())).size;

        document.getElementById('totalRevenue').textContent = totalRevenue.toFixed(2);
        document.getElementById('totalBills').textContent = totalBills;
        document.getElementById('totalCustomers').textContent = totalCustomers;

        document.querySelectorAll('.dashboard-box .loading').forEach(el => {
            el.style.display = 'none';
        });
    }

    //update
     // Initialize product table functionality
    initializeLaborTable();
    initializeProductTable();
    initializeLaborTable();
    initializeOutsideLatheTable();
    initializeTinkerPaintTable();


    // Removed unused function logAllBills

     // Rest of your initialization code...
    if (document.querySelector('.dashboard-container')) {
        await initializeDashboard();
         
        const refreshBtn = document.getElementById('refreshBtn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', async () => {
                showLoading();
                await initializeDashboard();
                hideLoading();
            });
        }
    }
     //end update

    // Initialize bills table if on bills page
    if (document.querySelector('.dashboard-container')) {
        await initializeDashboard();
    } else if (document.getElementById('billsTableBody')) {
        // We're on the view bills page
        loadAndDisplayBills();
    }

    // Explicitly hide modals on page load
    const editModal = document.getElementById('editModal');
    const deleteModal = document.getElementById('deleteModal');
    
    if (editModal) {
        editModal.style.display = 'none';
    }
    
    if (deleteModal) {
        deleteModal.style.display = 'none';
    }

    if (document.querySelector('.dashboard-stats')) {
        await initializeDashboard();
        
        // Add refresh button functionality
        const refreshBtn = document.getElementById('refreshBtn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', async () => {
                showLoading();
                await initializeDashboard();
                hideLoading();
            });
        }
    }

    if (document.getElementById('recentBillsTable')) {
        await displayRecentBills();
    }


    // Set up event listeners for the edit form
    const editForm = document.getElementById('editBillForm');
    if (editForm) {
        console.log('Edit form found');
        editForm.addEventListener('submit', async (event) => {
            
            event.preventDefault();
            console.log('Edit form submitted');
            showLoading();

            try {
                
                const productRows = document.querySelectorAll('#editProductTable tbody tr');
                const products = Array.from(productRows).map(row => ({
                    particulars: row.querySelector('input[name="editParticulars[]"]').value,
                    quantity: parseFloat(row.querySelector('input[name="editQuantity[]"]').value) || 0,
                    price: parseFloat(row.querySelector('input[name="editPrice[]"]').value) || 0,
                    total: parseFloat(row.querySelector('input[name="editTotal[]"]').value) || 0,
                    serialNo: (() => {
                        const serialNo = parseInt(row.cells[0].textContent);
                        return isNaN(serialNo) ? 0 : serialNo;
                    })()
                }));

                    // Labor calculations
                const laborRows = document.querySelectorAll('#editLaborTable tbody tr');
                const laborItems = Array.from(laborRows).map(row => ({
                    particulars: row.querySelector('input[name="editLaborParticulars[]"]')?.value || "",
                    price: parseFloat(row.querySelector('input[name="editLaborPrice[]"]')?.value) || 0,
                    serialNo: (() => {
                        const serialNo = parseInt(row.cells[0].textContent);
                        return isNaN(serialNo) ? 0 : serialNo;
                    })()
                }));
                    


                // Calculate labor total
                const laborTotal = laborItems.reduce((sum, item) => sum + item.price, 0);
                
                // Calculate service cost (products total)
                const serviceCost = products.reduce((sum, product) => sum + product.total, 0);
                
                // Get discount
                const discount = parseFloat(document.getElementById('editDiscount').value) || 0;
                
                // Calculate final total
                const totalAmount = Math.max(laborTotal + serviceCost - discount, 0);
                    
                
                const updatedBill = {
                    id: parseInt(document.getElementById('editBillId').value),
                    customerName: document.getElementById('editCustomerName').value,
                    vehicleNumber: document.getElementById('editVehicleNumber').value.toUpperCase(),
                    model: document.getElementById('editModel').value,
                    km: parseFloat(document.getElementById('editKilometer').value) || 0,
                    date: document.getElementById('editDate').value,
                    remarks: document.getElementById('editRemarks').value || '',
                    products: products,
                    laborItems: laborItems,
                    laborTotal: laborTotal,
                    serviceCost: serviceCost,
                    discount: discount,
                    totalAmount: totalAmount,
                    updatedAt: new Date().toISOString()
                };

            // Calculate total amount
            updatedBill.totalAmount = updatedBill.laborTotal + updatedBill.serviceCost - updatedBill.discount;

            
            console.log('Attempting to update bill:', updatedBill);
            await billingSystem.updateBill(updatedBill);
            console.log('Bill updated successfully');
            
            await initializeDashboard();
            showSuccess('Bill updated successfully!');
            closeEditModal();
            loadAndDisplayBills(currentPage);
        } catch (error) {
            console.error('Error updating bill:', error);
            showError(error.message || 'Error updating bill. Please try again.');
        } finally {
            hideLoading();
            }
        });
    }else {
        console.error('Edit form not found');
    }

    /////////////////////////////////////////////////
    const editProductTable = document.getElementById('editProductTable');
    if (editProductTable) {
        // Listen for changes in quantity and price
        editProductTable.addEventListener('input', (e) => {
            if (e.target.classList.contains('qty') || e.target.classList.contains('price')) {
                calculateEditTotal(e.target.closest('tr'));
            }
        });

        // Listen for row removal
        editProductTable.addEventListener('click', (e) => {
            if (e.target.classList.contains('remove-row')) {
                e.target.closest('tr').remove();
                // No need to renumber rows - serial numbers are preserved
                calculateEditServiceCost();
            }
        });
    }

    // Add row button for edit form
    const editAddRowBtn = document.getElementById('editAddRow');
    if (editAddRowBtn) {
        editAddRowBtn.addEventListener('click', () => {
            const tbody = document.querySelector('#editProductTable tbody');
            const existingRows = tbody.querySelectorAll('tr');
            const maxSerialNo = existingRows.length > 0 ? 
                Math.max(...Array.from(existingRows).map(row => {
                    const serialNo = parseInt(row.cells[0].textContent);
                    return isNaN(serialNo) ? 0 : serialNo;
                })) : 0;
            const newSerialNo = maxSerialNo + 1;
            
            const newRow = document.createElement('tr');
            newRow.innerHTML = `
                <td>${newSerialNo}</td>
                <td><input type="text" class="form-control" name="editParticulars[]" placeholder="Enter product name"></td>
                <td><input type="number" class="form-control qty" name="editQuantity[]" placeholder="Qty" min="0.01" step="0.01" value="1"></td>
                <td><input type="number" class="form-control price" name="editPrice[]" placeholder="Price" min="0" step="0.01" value="0"></td>
                <td><input type="text" class="form-control total" name="editTotal[]" readonly value="0"></td>
                <td><button type="button" class="btn btn-danger remove-row">Remove</button></td>
            `;
            tbody.appendChild(newRow);
            calculateEditTotal(newRow);
        });
    }
    //////////////////////////////////////////////////////////




    // Set up event listeners for create form
    const createForm = document.getElementById('billForm');
    if (createForm) {
        createForm.addEventListener('submit', handleCreateBill);

        // Add event listeners for calculation
        const calcElements = ['laborCharges', 'serviceCost', 'discount'];
        calcElements.forEach(id => {
            const element = document.getElementById(id);
            if (element) {
                element.addEventListener('input', calculateTotal);
            }
        });
    }

    // Set up modal close buttons
    const modals = document.querySelectorAll('.modal');
    modals.forEach(modal => {
        const closeBtn = modal.querySelector('.close');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                modal.style.display = 'none';
            });
        }

        // Close modal when clicking outside
        window.addEventListener('click', (event) => {
            if (event.target === modal) {
                modal.style.display = 'none';
            }
        });
    });

    // Set up filter event listeners
    const unifiedSearch = document.getElementById('unifiedSearch');
    if (unifiedSearch) {
        console.log('✅ Setting up unified search event listeners');
        
        // Real-time search with immediate updates (like WhatsApp)
        unifiedSearch.addEventListener('input', (e) => {
            console.log('🔍 Search input event triggered:', e.target.value);
            applyUnifiedSearch();
        });
        
        // Also trigger on keyup for better responsiveness
        unifiedSearch.addEventListener('keyup', (e) => {
            console.log('🔍 Search keyup event triggered:', e.target.value);
            applyUnifiedSearch();
        });
        
        // Add change event as backup
        unifiedSearch.addEventListener('change', (e) => {
            console.log('🔍 Search change event triggered:', e.target.value);
            applyUnifiedSearch();
        });
    } else {
        console.warn('⚠️ Unified search input not found');
    }

    // Set up date filter event listeners
    const dateFilterType = document.getElementById('dateFilterType');
    if (dateFilterType) {
        dateFilterType.addEventListener('change', handleDateFilterChange);
    }

    const startDate = document.getElementById('startDate');
    const endDate = document.getElementById('endDate');
    
    if (startDate) {
        startDate.addEventListener('change', () => {
            // Only apply search if custom range is selected
            const dateFilterType = document.getElementById('dateFilterType')?.value || 'all';
            if (dateFilterType === 'custom') {
                applyUnifiedSearch();
            }
        });
    }
    
    if (endDate) {
        endDate.addEventListener('change', () => {
            // Only apply search if custom range is selected
            const dateFilterType = document.getElementById('dateFilterType')?.value || 'all';
            if (dateFilterType === 'custom') {
                applyUnifiedSearch();
            }
        });
    }

    // Set up mobile menu toggle
    const mobileToggle = document.getElementById('mobileToggle');
    const sidebar = document.getElementById('sidebar');
    if (mobileToggle && sidebar) {
        mobileToggle.addEventListener('click', () => {
            sidebar.classList.toggle('active');
        });
    }

    //delete
    const deleteButton = document.querySelector('#deleteModal .btn-danger');
    const cancelButton = document.querySelector('#deleteModal .btn-secondary');
    
    if (deleteButton) {
        deleteButton.addEventListener('click', confirmDelete);
    }
    
    if (cancelButton) {
        cancelButton.addEventListener('click', closeDeleteModal);
    }

    // Set up pagination buttons
    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    
    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            previousPage();
        });
    }
    
    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            nextPage();
        });
    }

    




});

// ✅ Test connections between script.js and HTML
document.addEventListener("DOMContentLoaded", () => {
    console.log("✅ script.js is loaded and DOM is ready!");

    // Test: Check a button
    const testBtn = document.querySelector("button");
    if (testBtn) {
        testBtn.addEventListener("click", () => {
            alert("✅ Button is working and connected to script.js!");
        });
        console.log("✅ First button found and event listener attached.");
    } else {
        console.warn("⚠️ No button found in the page.");
    }

    // Test: Check an input
    const testInput = document.querySelector("input");
    if (testInput) {
        testInput.addEventListener("input", () => {
            console.log("✅ Input value changed:", testInput.value);
        });
        console.log("✅ First input found and event listener attached.");
    } else {
        console.warn("⚠️ No input found in the page.");
    }
});
