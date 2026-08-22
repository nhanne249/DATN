/**
 * Test script for Asset Management API
 * Run: npx ts-node test-asset-api.ts
 *
 * Requires server running on http://localhost:3000
 */

const API = 'http://localhost:3000/api';

// Fake data
const FAKE_PROPERTY_ID = '00000000-0000-0000-0000-000000000001';
const FAKE_ROOM_ID = '00000000-0000-0000-0000-000000000002';

let ADMIN_TOKEN = '';
let createdSchemaId = '';
let createdRoomAssetId = '';

// ── Helpers ──────────────────────────────────────────────────────────────

async function api(method: string, path: string, body?: any, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const status = res.status;
  let data: any;
  try { data = await res.json(); } catch { data = null; }

  const ok = status >= 200 && status < 300;
  console.log(`  ${ok ? '✅' : '❌'} ${method} ${path} → ${status}`);
  if (!ok) console.log(`     Error: ${JSON.stringify(data).slice(0, 200)}`);
  return { status, data, ok };
}

function log(label: string) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ${label}`);
  console.log('='.repeat(60));
}

// ── Tests ────────────────────────────────────────────────────────────────

async function login() {
  log('1. LOGIN (get JWT token)');
  const res = await api('POST', '/auth/login', {
    username: 'admin',
    password: 'Admin123@',
  });
  if (res.ok && res.data?.accessToken) {
    ADMIN_TOKEN = res.data.accessToken;
    console.log(`  ✅ Token obtained (${ADMIN_TOKEN.slice(0, 20)}...)`);
  } else {
    console.log('  ⚠️  Login failed, tests will run without auth');
    console.log('  Response:', JSON.stringify(res.data).slice(0, 300));
  }
}

async function testGetPropertyId() {
  log('2. GET FIRST PROPERTY (need real propertyId)');
  const res = await api('GET', '/admin/properties', undefined, ADMIN_TOKEN);
  if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
    const prop = res.data[0];
    console.log(`  Found property: ${prop.name} (${prop.id})`);
    return prop.id;
  }
  console.log('  ⚠️  No properties found, using fake ID');
  return FAKE_PROPERTY_ID;
}

async function testGetFirstRoom(propertyId: string) {
  log('3. GET FIRST ROOM (need real roomId)');
  const res = await api('GET', `/rooms?propertyId=${propertyId}`, undefined, ADMIN_TOKEN);
  if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
    const room = res.data[0];
    console.log(`  Found room: ${room.roomNumber} (${room.id})`);
    return room.id;
  }
  console.log('  ⚠️  No rooms found, using fake ID');
  return FAKE_ROOM_ID;
}

async function testCreateSchema(propertyId: string) {
  log('4. CREATE ASSET SCHEMA');
  const res = await api('POST', '/asset-schemas', {
    propertyId,
    name: 'Đồ điện tử (Test)',
    description: 'Schema test - đồ điện tử trong phòng',
    attributes: [
      {
        key: 'brand',
        label: 'Thương hiệu',
        type: 'text',
        required: true,
        suggestions: ['Samsung', 'LG', 'Panasonic', 'Sony'],
      },
      {
        key: 'warranty_months',
        label: 'Bảo hành (tháng)',
        type: 'number',
        required: false,
        suggestions: [],
      },
      {
        key: 'condition',
        label: 'Tình trạng',
        type: 'select',
        required: true,
        suggestions: ['Mới', 'Tốt', 'Cần sửa chữa', 'Hư hỏng'],
      },
      {
        key: 'notes',
        label: 'Ghi chú',
        type: 'textarea',
        required: false,
        suggestions: [],
      },
    ],
  }, ADMIN_TOKEN);

  if (res.ok && res.data?.id) {
    createdSchemaId = res.data.id;
    console.log(`  Created schema: ${res.data.name} (${res.data.id})`);
    console.log(`  Attributes: ${res.data.attributes.length}`);
  }
  return res;
}

async function testGetSchemas(propertyId: string) {
  log('5. GET ALL SCHEMAS');
  const res = await api('GET', `/asset-schemas?propertyId=${propertyId}`, undefined, ADMIN_TOKEN);
  if (res.ok && Array.isArray(res.data)) {
    console.log(`  Found ${res.data.length} schema(s)`);
    res.data.forEach((s: any) => console.log(`    - ${s.name} (${s.attributes.length} attrs)`));
  }
  return res;
}

async function testGetSchemaById() {
  log('6. GET SCHEMA BY ID');
  if (!createdSchemaId) { console.log('  ⚠️  Skip (no schema created)'); return; }
  const res = await api('GET', `/asset-schemas/${createdSchemaId}`, undefined, ADMIN_TOKEN);
  if (res.ok) {
    console.log(`  Schema: ${res.data.name}`);
    console.log(`  Attributes:`);
    res.data.attributes.forEach((a: any) =>
      console.log(`    - ${a.label} (${a.type}${a.required ? ', required' : ''})`)
    );
  }
}

async function testUpdateSchema() {
  log('7. UPDATE SCHEMA');
  if (!createdSchemaId) { console.log('  ⚠️  Skip (no schema created)'); return; }
  const res = await api('PATCH', `/asset-schemas/${createdSchemaId}`, {
    name: 'Đồ điện tử (Updated)',
    description: 'Updated description',
  }, ADMIN_TOKEN);
  if (res.ok) {
    console.log(`  Updated name: ${res.data.name}`);
    console.log(`  Updated desc: ${res.data.description}`);
  }
}

async function testCreateRoomAsset(propertyId: string, roomId: string) {
  log('8. CREATE ROOM ASSET');
  if (!createdSchemaId) { console.log('  ⚠️  Skip (no schema created)'); return; }
  const res = await api('POST', '/room-assets', {
    propertyId,
    roomId,
    schemaId: createdSchemaId,
    name: 'Tivi Samsung 55 inch',
    quantity: 1,
    attributeValues: {
      brand: 'Samsung',
      warranty_months: 24,
      condition: 'Mới',
      notes: 'Tivi treo tường',
    },
  }, ADMIN_TOKEN);

  if (res.ok && res.data?.id) {
    createdRoomAssetId = res.data.id;
    console.log(`  Created asset: ${res.data.name} (${res.data.id})`);
    console.log(`  Quantity: ${res.data.quantity}`);
    console.log(`  Attrs: ${JSON.stringify(res.data.attributeValues)}`);
  }
}

async function testCreateSecondAsset(propertyId: string, roomId: string) {
  log('9. CREATE SECOND ROOM ASSET');
  if (!createdSchemaId) { console.log('  ⚠️  Skip (no schema created)'); return; }
  const res = await api('POST', '/room-assets', {
    propertyId,
    roomId,
    schemaId: createdSchemaId,
    name: 'Điều hòa Panasonic 1.5HP',
    quantity: 2,
    attributeValues: {
      brand: 'Panasonic',
      warranty_months: 12,
      condition: 'Tốt',
    },
  }, ADMIN_TOKEN);
  if (res.ok) console.log(`  Created: ${res.data.name} x${res.data.quantity}`);
}

async function testGetRoomAssets(roomId: string) {
  log('10. GET ROOM ASSETS');
  const res = await api('GET', `/room-assets?roomId=${roomId}`, undefined, ADMIN_TOKEN);
  if (res.ok && Array.isArray(res.data)) {
    console.log(`  Found ${res.data.length} asset(s) in room:`);
    res.data.forEach((a: any) => {
      console.log(`    - ${a.name} x${a.quantity} [${a.schema?.name || 'N/A'}]`);
      console.log(`      Attrs: ${JSON.stringify(a.attributeValues)}`);
    });
  }
}

async function testUpdateRoomAsset() {
  log('11. UPDATE ROOM ASSET');
  if (!createdRoomAssetId) { console.log('  ⚠️  Skip (no asset created)'); return; }
  const res = await api('PATCH', `/room-assets/${createdRoomAssetId}`, {
    quantity: 1,
    attributeValues: {
      brand: 'Samsung',
      warranty_months: 36,
      condition: 'Tốt',
      notes: 'Đã kiểm tra',
    },
  }, ADMIN_TOKEN);
  if (res.ok) {
    console.log(`  Updated: ${res.data.name} x${res.data.quantity}`);
    console.log(`  Attrs: ${JSON.stringify(res.data.attributeValues)}`);
  }
}

async function testGetRoomDetail(roomId: string) {
  log('12. GET ROOM DETAIL (with roomAssets)');
  const res = await api('GET', `/rooms/${roomId}`, undefined, ADMIN_TOKEN);
  if (res.ok) {
    console.log(`  Room: ${res.data.roomNumber}`);
    console.log(`  Type: ${res.data.roomType?.name}`);
    console.log(`  Assets: ${res.data.roomAssets?.length || 0}`);
    if (res.data.roomAssets) {
      res.data.roomAssets.forEach((a: any) =>
        console.log(`    - ${a.name} x${a.quantity}`)
      );
    }
  }
}

async function testDeleteRoomAsset() {
  log('13. DELETE ROOM ASSET');
  if (!createdRoomAssetId) { console.log('  ⚠️  Skip (no asset created)'); return; }
  const res = await api('DELETE', `/room-assets/${createdRoomAssetId}`, undefined, ADMIN_TOKEN);
  if (res.ok) console.log('  Deleted successfully');
}

async function testDeleteSchema() {
  log('14. DELETE SCHEMA');
  if (!createdSchemaId) { console.log('  ⚠️  Skip (no schema created)'); return; }
  const res = await api('DELETE', `/asset-schemas/${createdSchemaId}`, undefined, ADMIN_TOKEN);
  if (res.ok) console.log('  Deleted successfully');
}

async function testPublicRooms(propertyId: string) {
  log('15. PUBLIC: GET ROOMS (with assets)');
  // Use property ID as slug or find the slug
  const res = await api('GET', `/public/${propertyId}/rooms`);
  if (res.ok && Array.isArray(res.data)) {
    console.log(`  Found ${res.data.length} room type(s):`);
    res.data.forEach((rt: any) => {
      console.log(`    - ${rt.name}: ${rt.assets?.length || 0} asset(s)`);
      if (rt.assets) {
        rt.assets.forEach((a: any) =>
          console.log(`      · ${a.name} x${a.quantity}`)
        );
      }
    });
  } else {
    console.log(`  Status: ${res.status}`);
    console.log(`  Response: ${JSON.stringify(res.data).slice(0, 300)}`);
  }
}

// ── Main ─────────────────────────────────────────────────────────────────

async function main() {
  console.log('🏨 Asset Management API Test Suite');
  console.log('Target:', API);
  console.log('');

  try {
    await login();
    const propertyId = await testGetPropertyId();
    const roomId = await testGetFirstRoom(propertyId);

    await testCreateSchema(propertyId);
    await testGetSchemas(propertyId);
    await testGetSchemaById();
    await testUpdateSchema();
    await testCreateRoomAsset(propertyId, roomId);
    await testCreateSecondAsset(propertyId, roomId);
    await testGetRoomAssets(roomId);
    await testUpdateRoomAsset();
    await testGetRoomDetail(roomId);
    await testDeleteRoomAsset();
    await testDeleteSchema();
    await testPublicRooms(propertyId);

    log('DONE');
    console.log('✅ All tests completed!');
  } catch (err: any) {
    console.error('\n❌ Test failed:', err.message);
    console.error(err.stack);
  }
}

main();
