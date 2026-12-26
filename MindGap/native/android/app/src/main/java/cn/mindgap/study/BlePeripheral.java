package cn.mindgap.study;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;
import android.util.Base64;

import org.json.JSONObject;
import org.json.JSONException;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.UUID;

import static cn.mindgap.study.StudyActivity.json;

/** One explicit, foreground-only GATT session. No discovery, bonding, location
 * or automatic reconnect. Framing and packet ACKs live in the shared UI. */
final class BlePeripheral {
    static final int PERMISSION = 53;
    private static final UUID SERVICE = UUID.fromString("8dd5a100-93ed-4d50-b475-18095f2e4d47");
    private static final UUID RX = UUID.fromString("8dd5a101-93ed-4d50-b475-18095f2e4d47");
    private static final UUID TX = UUID.fromString("8dd5a102-93ed-4d50-b475-18095f2e4d47");
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final byte GOODBYE = 0x04;
    private static final String[] NEARBY = {
        Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_ADVERTISE
    };
    private static final String DENIED = "请在系统设置 → 应用 → 知隙 → 权限中允许附近设备。";
    private static final String UNAVAILABLE = "这台手机不支持蓝牙低功耗外设广播，请改用局域网。";
    private static final String OFF = "手机蓝牙未开启。请在系统设置中打开蓝牙后重试。";
    private static final String LOST = "电脑蓝牙已断开，请重新配对。";
    private final StudyActivity host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean foreground, asking;
    private Session session;

    BlePeripheral(StudyActivity host) { this.host = host; }

    boolean requesting() { return asking; }

    private boolean allowed() {
        if (Build.VERSION.SDK_INT < 31) return true;
        for (String name : NEARBY) {
            if (host.checkSelfPermission(name) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    // Probe only the hardware/API while permission is undetermined. The
    // definitive check is startAdvertising, after the explicit user action.
    private boolean supported() {
        if (!host.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return false;
        BluetoothManager manager = host.getSystemService(BluetoothManager.class);
        if (manager == null) return false;
        BluetoothAdapter adapter = manager.getAdapter();
        return adapter != null && (!allowed() || !adapter.isEnabled() || adapter.getBluetoothLeAdvertiser() != null);
    }

    void resume() {
        foreground = true;
        if (session != null) session.pickerUntil = 0;
        beginIfReady();
    }

    void pause() { foreground = false; }

    void stopped(boolean picking) {
        if (session == null) return;
        // A user-opened system camera or document picker owns the screen
        // briefly. Only hold an already subscribed peer, never a broadcast.
        if (picking && session.peer != null) {
            session.pickerUntil = SystemClock.elapsedRealtime() + 180000;
        } else {
            leave("知隙已进入后台，蓝牙连接已关闭。");
        }
    }

    void permissionResult() {
        if (!asking) return;
        asking = false;
        if (!allowed()) close(DENIED);
        else beginIfReady();
    }

    private void beginIfReady() {
        if (foreground && !asking && session != null && session.server == null) {
            session.runChecked(session::begin);
        }
    }

    void command(String id, String op, JSONObject data, boolean otherPermission) throws JSONException {
        if ("ble.supported".equals(op)) {
            host.reply(id, json("supported", supported()));
            return;
        }
        String token = data.getString("token");
        if (!UUID.fromString(token).toString().equals(token)) throw new IllegalArgumentException();
        if ("ble.start".equals(op)) {
            if (session != null) { host.fail(id, "已有蓝牙会话，请先断开。"); return; }
            if (!foreground) { host.fail(id, "请回到知隙界面开启蓝牙配对。"); return; }
            if (asking || otherPermission) { host.fail(id, "请先处理当前权限请求。"); return; }
            if (!supported()) { host.fail(id, UNAVAILABLE); return; }
            session = new Session(id, token);
            if (!allowed()) {
                asking = true;
                try { host.requestPermissions(NEARBY, PERMISSION); }
                catch (RuntimeException e) { asking = false; close(DENIED); }
            } else {
                beginIfReady();
            }
            return;
        }

        Session s = session;
        if ("ble.stop".equals(op)) {
            if (s != null && token.equals(s.token)) leave("蓝牙连接已关闭。");
            host.reply(id, json());
            return;
        }
        if (s == null || !token.equals(s.token) || s.peer == null) {
            host.fail(id, LOST);
            return;
        }
        if ("ble.accept".equals(op)) {
            int ticket = data.getInt("ticket");
            if (ticket != s.ticket || s.pendingRead == null) {
                host.fail(id, "蓝牙分片不匹配。");
                close("蓝牙接收顺序异常。");
                return;
            }
            s.runChecked(() -> {
                int request = s.pendingRead;
                s.pendingRead = null;
                s.respond(s.peer, request, BluetoothGatt.GATT_SUCCESS, null);
            });
            if (s == session) host.reply(id, json());
            else host.fail(id, LOST);
        } else if ("ble.write".equals(op)) {
            String text = data.getString("value");
            if (s.pendingWrite != null || text.length() > 684) {
                host.fail(id, "蓝牙发送队列异常。");
                close("请重新建立蓝牙连接。");
                return;
            }
            s.pendingWrite = id;
            s.runChecked(() -> s.indicate(Base64.decode(text, Base64.NO_WRAP)));
        }
    }

    // Unregistering a GATT server need not tear down the underlying BLE link.
    // Tell the subscribed central first, without delaying local teardown or
    // replacing an in-flight indication. Never put the reason on the wire.
    private void leave(String reason) {
        Session s = session;
        if (s != null && s.peer != null && s.pendingWrite == null) {
            try { s.notifyPeer(new byte[]{GOODBYE}); } catch (RuntimeException ignored) {}
        }
        close(reason);
    }

    void close(String reason) {
        Session old = session;
        session = null;
        if (old == null) return;
        main.removeCallbacks(old.watch);
        old.stopAdvertising();
        if (old.server != null) {
            if (old.peer != null) {
                try { old.server.cancelConnection(old.peer); } catch (RuntimeException ignored) {}
            }
            try { old.server.close(); } catch (RuntimeException ignored) {}
        }
        if (old.pendingStart != null) host.fail(old.pendingStart, reason);
        if (old.pendingWrite != null) host.fail(old.pendingWrite, reason);
        host.event("ble", json("token",old.token,"type","closed","reason",reason));
    }

    private final class Session extends BluetoothGattServerCallback {
        final String token;
        String pendingStart, pendingWrite;
        Integer pendingRead;
        int ticket, maxFrame = 20;
        long broadcastUntil, pickerUntil, readUntil, writeUntil;
        BluetoothAdapter adapter;
        BluetoothLeAdvertiser advertiser;
        BluetoothDevice peer;
        BluetoothGattServer server;
        BluetoothGattCharacteristic tx;
        boolean advertising;
        final LinkedHashMap<BluetoothDevice,Integer> capacities = new LinkedHashMap<>();

        Session(String id, String token) {
            this.token = token;
            pendingStart = id;
        }

        void runChecked(Runnable op) {
            if (session != this) return;
            try { op.run(); }
            catch (SecurityException denied) { close(DENIED); }
            catch (RuntimeException unavailable) { close("蓝牙服务不可用，请检查设备状态后重试。"); }
        }

        void dispatch(Runnable op) { main.post(() -> runChecked(op)); }

        final Runnable watch = new Runnable() {
            @Override public void run() {
                runChecked(() -> {
                    long now = SystemClock.elapsedRealtime();
                    if (!adapter.isEnabled()) close(OFF);
                    else if (pickerUntil > 0 && now >= pickerUntil) leave("离开知隙时间过长，请重新配对。");
                    else if (peer == null && now >= broadcastUntil) close("蓝牙等待超时，已停止广播。");
                    else if ((pendingRead != null && now >= readUntil) ||
                             (pendingWrite != null && now >= writeUntil)) close("蓝牙传输超时，请重新连接。");
                    else main.postDelayed(this, 2000);
                });
            }
        };

        void begin() {
            BluetoothManager manager = host.getSystemService(BluetoothManager.class);
            adapter = manager.getAdapter();
            if (!adapter.isEnabled()) { close(OFF); return; }
            advertiser = adapter.getBluetoothLeAdvertiser();
            if (advertiser == null) { close(UNAVAILABLE); return; }
            server = manager.openGattServer(host, this);
            if (server == null) { close("手机无法打开蓝牙服务，请稍后重试。"); return; }
            BluetoothGattService svc = new BluetoothGattService(SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY);
            BluetoothGattCharacteristic rx = new BluetoothGattCharacteristic(RX,
                BluetoothGattCharacteristic.PROPERTY_WRITE, BluetoothGattCharacteristic.PERMISSION_WRITE);
            tx = new BluetoothGattCharacteristic(TX, BluetoothGattCharacteristic.PROPERTY_INDICATE, 0);
            tx.addDescriptor(new BluetoothGattDescriptor(CCCD,
                BluetoothGattDescriptor.PERMISSION_WRITE | BluetoothGattDescriptor.PERMISSION_READ));
            svc.addCharacteristic(rx);
            svc.addCharacteristic(tx);
            if (!server.addService(svc)) { close("蓝牙服务注册失败。"); return; }
            broadcastUntil = SystemClock.elapsedRealtime() + 120000;
            main.postDelayed(watch, 2000);
        }

        @Override public void onServiceAdded(int status, BluetoothGattService service) {
            dispatch(() -> {
                if (status != BluetoothGatt.GATT_SUCCESS || !SERVICE.equals(service.getUuid())) {
                    close("蓝牙服务注册失败，请重新连接。");
                    return;
                }
                if (!foreground) { close("请在前台开启蓝牙配对。"); return; }
                // A single UUID and flags fit a legacy 31-byte advertisement.
                // Do not broadcast the user's name, file name or device name.
                AdvertiseData data = new AdvertiseData.Builder()
                    .addServiceUuid(new ParcelUuid(SERVICE)).build();
                AdvertiseSettings settings = new AdvertiseSettings.Builder()
                    .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED)
                    .setConnectable(true).setTimeout(120000).build();
                advertising = true;
                advertiser.startAdvertising(settings, data, advertised);
            });
        }

        final AdvertiseCallback advertised = new AdvertiseCallback() {
            @Override public void onStartSuccess(AdvertiseSettings settings) {
                main.post(() -> {
                    // A late success can race cancellation during registration.
                    if (session != Session.this || !advertising) {
                        try { advertiser.stopAdvertising(advertised); } catch (RuntimeException ignored) {}
                    }
                    if (session != Session.this) return;
                    if (pendingStart != null) host.reply(pendingStart, json());
                    pendingStart = null;
                });
            }
            @Override public void onStartFailure(int code) {
                dispatch(() -> close(code == ADVERTISE_FAILED_FEATURE_UNSUPPORTED ? UNAVAILABLE :
                    code == ADVERTISE_FAILED_TOO_MANY_ADVERTISERS ? "其他应用正在使用蓝牙广播，请关闭后重试。" :
                    "蓝牙广播失败，请确认设备支持外设模式后重试。"));
            }
        };

        void stopAdvertising() {
            if (!advertising) return;
            advertising = false;
            try { advertiser.stopAdvertising(advertised); } catch (RuntimeException ignored) {}
        }

        @Override public void onConnectionStateChange(BluetoothDevice device, int status, int state) {
            dispatch(() -> {
                if (state == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                    capacities.remove(device);
                    if (device.equals(peer)) close(LOST);
                }
            });
        }

        @Override public void onMtuChanged(BluetoothDevice device, int mtu) {
            dispatch(() -> {
                int frame = Math.min(512, Math.max(20, mtu - 3));
                if (device.equals(peer) && frame < maxFrame) { close("蓝牙传输容量改变，请重新连接。"); return; }
                if (capacities.size() >= 8) capacities.remove(capacities.keySet().iterator().next());
                capacities.put(device, frame);
            });
        }

        void respond(BluetoothDevice device, int request, int status, byte[] value) {
            if (!server.sendResponse(device, request, status, 0, value) && device.equals(peer)) close(LOST);
        }

        private boolean cccd(BluetoothGattDescriptor d) {
            return CCCD.equals(d.getUuid()) && TX.equals(d.getCharacteristic().getUuid());
        }

        @Override public void onDescriptorReadRequest(BluetoothDevice device, int request, int offset,
                                                       BluetoothGattDescriptor d) {
            dispatch(() -> {
                if (offset != 0 || !cccd(d)) {
                    respond(device, request, BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED, null);
                } else {
                    respond(device, request, BluetoothGatt.GATT_SUCCESS, device.equals(peer) ?
                        BluetoothGattDescriptor.ENABLE_INDICATION_VALUE :
                        BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE);
                }
            });
        }

        @Override public void onDescriptorWriteRequest(BluetoothDevice device, int request, BluetoothGattDescriptor d,
                boolean prepared, boolean response, int offset, byte[] value) {
            dispatch(() -> {
                if (!response) return;
                if (prepared || offset != 0 || !cccd(d) || (peer != null && !device.equals(peer))) {
                    respond(device,request,BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED,null);
                } else if (Arrays.equals(value,BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE)) {
                    respond(device,request,BluetoothGatt.GATT_SUCCESS,null);
                    if (device.equals(peer)) close("电脑已取消蓝牙订阅。");
                } else if (!Arrays.equals(value,BluetoothGattDescriptor.ENABLE_INDICATION_VALUE) ||
                           (peer == null && (!foreground || !advertising))) {
                    respond(device,request,BluetoothGatt.GATT_WRITE_NOT_PERMITTED,null);
                } else if (peer != null) {
                    respond(device,request,BluetoothGatt.GATT_SUCCESS,null);
                } else {
                    // A generic ACL connection is not consent to use our service.
                    // Bind just one central, only when it subscribes to this TX.
                    peer = device;
                    maxFrame = capacities.getOrDefault(peer, 20);
                    stopAdvertising();
                    respond(device,request,BluetoothGatt.GATT_SUCCESS,null);
                    if (session == this) host.event("ble", json("type","open","token",token,"maxFrame",maxFrame));
                }
            });
        }

        @Override public void onCharacteristicReadRequest(BluetoothDevice device, int request, int offset,
                                                           BluetoothGattCharacteristic characteristic) {
            dispatch(() -> respond(device,request,BluetoothGatt.GATT_READ_NOT_PERMITTED,null));
        }

        @Override public void onExecuteWrite(BluetoothDevice device, int request, boolean execute) {
            dispatch(() -> respond(device,request,BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED,null));
        }

        @Override public void onCharacteristicWriteRequest(BluetoothDevice device, int request,
                BluetoothGattCharacteristic ch, boolean prepared, boolean response, int offset, byte[] value) {
            dispatch(() -> {
                if (!device.equals(peer) || !RX.equals(ch.getUuid())) {
                    if (response) respond(device,request,BluetoothGatt.GATT_WRITE_NOT_PERMITTED,null);
                    return;
                }
                if (prepared || !response || offset != 0 || value == null || value.length < 1 ||
                        value.length > maxFrame || pendingRead != null) {
                    if (response) respond(device,request,BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED,null);
                    close("收到无效蓝牙写入，已断开。");
                    return;
                }
                pendingRead = request;
                readUntil = SystemClock.elapsedRealtime() + 14000;
                host.event("ble",json("type","frame","token",token,"ticket",++ticket,
                    "value",Base64.encodeToString(value,Base64.NO_WRAP)));
            });
        }

        void indicate(byte[] value) {
            if (value.length == 0 || value.length > maxFrame) { close("蓝牙分片过长或为空。"); return; }
            writeUntil = SystemClock.elapsedRealtime() + 14000;
            if (!notifyPeer(value)) close("手机无法发送蓝牙分片，请重新配对。");
        }

        @SuppressWarnings("deprecation")
        boolean notifyPeer(byte[] value) {
            if (Build.VERSION.SDK_INT >= 33) return server.notifyCharacteristicChanged(peer,tx,true,value) == 0;
            // The legacy API borrows this value until onNotificationSent.
            return tx.setValue(value) && server.notifyCharacteristicChanged(peer,tx,true);
        }

        @Override public void onNotificationSent(BluetoothDevice device, int status) {
            dispatch(() -> {
                if (!device.equals(peer) || pendingWrite == null) return;
                if (status != BluetoothGatt.GATT_SUCCESS) { close("电脑未确认蓝牙分片。"); return; }
                String id = pendingWrite;
                pendingWrite = null;
                host.reply(id,json());
            });
        }
    }
}
