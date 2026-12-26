using System.Runtime.InteropServices;
using System.Text.Json;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Devices.Bluetooth.GenericAttributeProfile;
using Windows.Devices.Radios;
using Windows.Storage.Streams;

namespace MindGap;

// WebView messages enter on the window thread. Only one scan/link may be
// alive. A token ties the asynchronous replies and all GATT events to it.
internal sealed class BleCentral(Action<object> send)
{
    Link? active;

    public void Reset()
    {
        var old=active;
        active=null;
        old?.Dispose();
    }

    static async Task<bool> Supported()
    {
        try
        {
            var adapter=await BluetoothAdapter.GetDefaultAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(3));
            return adapter is { IsLowEnergySupported:true, IsCentralRoleSupported:true };
        }
        catch(Exception e) when(e is TimeoutException or COMException or UnauthorizedAccessException or InvalidOperationException)
        {
            return false;
        }
    }

    public async Task<object> Handle(string op, JsonElement data)
    {
        if(op=="ble.supported")return new { supported=await Supported() };
        if(!Guid.TryParseExact(data.GetProperty("token").GetString(),"D",out var token) || token==Guid.Empty)
            throw new InvalidOperationException("蓝牙连接标识无效。");
        if(op=="ble.stop")
        {
            if(active?.Token==token)Reset();
            return true;
        }
        if(op=="ble.scan")
        {
            if(active!=null) throw new InvalidOperationException("请先关闭已有的蓝牙配对。");
            active=new Link(token,send,Reset);
        }
        var link=active;
        if(link==null||link.Token!=token)throw new InvalidOperationException("蓝牙配对已结束，请重新连接。");
        try
        {
            switch(op)
            {
                case "ble.scan":await link.Scan();break;
                case "ble.connect":await link.Connect(data.GetProperty("choice").GetGuid());break;
                case "ble.write":await link.Write(data.GetProperty("value").GetString());break;
                case "ble.accept":link.Accept(data.GetProperty("ticket").GetInt32());break;
                default:throw new BleError("蓝牙操作无效。");
            }
            return true;
        }
        catch(Exception e)
        {
            if(active==link)Reset();
            string message=e switch
            {
                BleError=>e.Message,
                UnauthorizedAccessException=>"Windows 未授权访问蓝牙，请检查蓝牙权限。",
                OperationCanceledException=>"蓝牙连接已取消。",
                _=>"蓝牙操作失败，请确认电脑和手机的蓝牙已开启，并保持手机在附近。"
            };
            throw new InvalidOperationException(message);
        }
    }

    sealed class BleError(string message):Exception(message);

    sealed class Link : IDisposable
    {
        // The phone advertises this service; never enumerate, pair with or
        // connect to a device by a name or an address supplied by script.
        static readonly Guid Service=new("8dd5a100-93ed-4d50-b475-18095f2e4d47");
        static readonly Guid Receive=new("8dd5a101-93ed-4d50-b475-18095f2e4d47");
        static readonly Guid Indicate=new("8dd5a102-93ed-4d50-b475-18095f2e4d47");
        record Phone(ulong Address,BluetoothAddressType Type);
        sealed class Choice
        {
            public Guid Id {get;}=Guid.NewGuid();
            public long Seen,Reported;
        }

        public Guid Token {get;}
        readonly Dictionary<Phone,Choice> nearby=new();
        readonly Action<object> send;
        readonly Action end;
        readonly SynchronizationContext ui;
        readonly CancellationTokenSource cancellation=new();
        readonly System.Windows.Forms.Timer deadline=new();
        string timeout="";
        BluetoothLEAdvertisementWatcher? watcher;
        BluetoothLEDevice? phone;
        GattDeviceService? service;
        GattCharacteristic? rx,tx;
        volatile bool disposed;
        bool ready,writing;
        int beaconBacklog,pending,ticket,accepted;

        public Link(Guid token,Action<object> send,Action end)
        {
            Token=token;
            this.send=send;
            this.end=end;
            ui=SynchronizationContext.Current ?? throw new BleError("请在知隙窗口内配对。");
            deadline.Tick+=(_,_)=>Lost(timeout);
        }

        void Limit(int ms,string reason)
        {
            deadline.Stop();
            timeout=reason;
            deadline.Interval=ms;
            deadline.Start();
        }
        void Post(Action fn)
        {
            if(disposed)return;
            ui.Post(_=>{
                if(disposed)return;
                try {fn();}
                catch(Exception e) when(e is COMException or InvalidOperationException)
                {
                    if(!disposed)Lost("电脑蓝牙已不可用，请检查蓝牙开关。");
                }
            },null);
        }
        void Lost(string reason)
        {
            if(disposed)return;
            end();
            try {send(new { @event="ble", data=new {token=Token,type="closed",reason} });}
            catch(Exception e) when(e is COMException or InvalidOperationException) { /* renderer gone */ }
        }

        public async Task Scan()
        {
            Limit(8000,"无法访问电脑蓝牙，请检查蓝牙开关和权限。");
            var ct=cancellation.Token;
            var adapter=await BluetoothAdapter.GetDefaultAsync().AsTask(ct);
            ct.ThrowIfCancellationRequested();
            if(adapter is not { IsLowEnergySupported:true, IsCentralRoleSupported:true })
                throw new BleError("未找到可用的低功耗蓝牙适配器，请改用 Wi-Fi。");
            var radio=await adapter.GetRadioAsync().AsTask(ct);
            ct.ThrowIfCancellationRequested();
            if(radio?.State is RadioState.Off or RadioState.Disabled)
                throw new BleError("电脑蓝牙未开启，请在 Windows 设置中打开后重试。");

            watcher=new BluetoothLEAdvertisementWatcher { ScanningMode=BluetoothLEScanningMode.Passive };
            watcher.AdvertisementFilter.Advertisement.ServiceUuids.Add(Service);
            watcher.Received+=Found;
            watcher.Stopped+=Stopped;
            watcher.Start();
            Limit(45000,"查找时间已到，请在安卓知隙开启配对后重新查找。");
        }

        void Found(BluetoothLEAdvertisementWatcher sender,BluetoothLEAdvertisementReceivedEventArgs ev)
        {
            if(disposed)return;
            Phone peer;
            int dbm;
            try
            {
                if(!ev.Advertisement.ServiceUuids.Contains(Service))return;
                var type=OperatingSystem.IsWindowsVersionAtLeast(10,0,19041)
                    ? ev.BluetoothAddressType : BluetoothAddressType.Unspecified;
                peer=new(ev.BluetoothAddress,type);
                dbm=ev.RawSignalStrengthInDBm;
            }
            catch(Exception e) when(e is COMException or InvalidOperationException)
            {
                Post(()=>Lost("无法读取蓝牙广播，请重新查找。"));
                return;
            }
            if(Interlocked.Increment(ref beaconBacklog)>32)
            {
                Interlocked.Decrement(ref beaconBacklog);
                return;
            }
            long now=Environment.TickCount64;
            Post(()=>{
                Interlocked.Decrement(ref beaconBacklog);
                if(watcher==null)return;
                if(!nearby.TryGetValue(peer,out var choice))
                {
                    if(nearby.Count>=24)return;
                    nearby.Add(peer,choice=new());
                }
                choice.Seen=now;
                if(choice.Reported!=0 && now-choice.Reported<1200)return;
                choice.Reported=now;
                send(new { @event="ble",data=new { token=Token,type="device",choice=choice.Id,dbm } });
            });
        }

        void Stopped(BluetoothLEAdvertisementWatcher sender,BluetoothLEAdvertisementWatcherStoppedEventArgs ev)
            =>Post(()=>{if(watcher!=null)Lost("Windows 已停止查找，请检查蓝牙开关和权限。");});

        void StopScan()
        {
            if(watcher==null)return;
            var old=watcher;
            watcher=null;
            old.Received-=Found;
            old.Stopped-=Stopped;
            if(old.Status==BluetoothLEAdvertisementWatcherStatus.Started)old.Stop();
            nearby.Clear();
        }

        static void Success(GattCommunicationStatus result,string why)
        {
            if(result==GattCommunicationStatus.AccessDenied)throw new BleError("蓝牙访问被拒绝，请检查 Windows 权限。");
            if(result!=GattCommunicationStatus.Success)throw new BleError(why);
        }

        public async Task Connect(Guid id)
        {
            var (peer,choice)=nearby.FirstOrDefault(x=>x.Value.Id==id);
            if(watcher==null || peer==null || Environment.TickCount64-choice.Seen>8000)
                throw new BleError("手机已不在附近，请重新查找。");
            StopScan();
            Limit(30000,"连接超时，请确认手机在附近并保持知隙在前台。");
            var ct=cancellation.Token;
            var found=peer.Type==BluetoothAddressType.Unspecified
                ? await BluetoothLEDevice.FromBluetoothAddressAsync(peer.Address).AsTask(ct)
                : await BluetoothLEDevice.FromBluetoothAddressAsync(peer.Address,peer.Type).AsTask(ct);
            if(disposed) { found?.Dispose();return; }
            phone=found ?? throw new BleError("无法访问这台手机，请在安卓知隙重新开启蓝牙配对。");
            phone.ConnectionStatusChanged+=ConnectionChanged;
            var services=await phone.GetGattServicesForUuidAsync(Service,BluetoothCacheMode.Uncached).AsTask(ct);
            if(disposed || services.Status!=GattCommunicationStatus.Success || services.Services.Count!=1)
            {
                foreach(var extra in services.Services)extra.Dispose();
                ct.ThrowIfCancellationRequested();
                Success(services.Status,"没有找到手机上的知隙服务，请重新配对。");
                throw new BleError("没有找到唯一的知隙蓝牙服务，请重新配对。");
            }
            service=services.Services[0];
            var chars=await service.GetCharacteristicsAsync(BluetoothCacheMode.Uncached).AsTask(ct);
            ct.ThrowIfCancellationRequested();
            Success(chars.Status,"未能读取手机的蓝牙服务，请重试。");
            rx=chars.Characteristics.SingleOrDefault(c=>c.Uuid==Receive);
            tx=chars.Characteristics.SingleOrDefault(c=>c.Uuid==Indicate);
            if(rx==null || tx==null || !rx.CharacteristicProperties.HasFlag(GattCharacteristicProperties.Write)
                || !tx.CharacteristicProperties.HasFlag(GattCharacteristicProperties.Indicate))
                throw new BleError("蓝牙服务不兼容，请确认两端知隙版本。");

            tx.ValueChanged+=Data;
            var subscribed=await tx.WriteClientCharacteristicConfigurationDescriptorAsync(
                GattClientCharacteristicConfigurationDescriptorValue.Indicate).AsTask(ct);
            ct.ThrowIfCancellationRequested();
            Success(subscribed,"手机未接受蓝牙订阅，请重新配对。");
            if(phone.ConnectionStatus!=BluetoothConnectionStatus.Connected)
                throw new BleError("手机蓝牙连接已中断，请重新配对。");
            ready=true;
            deadline.Stop();
        }

        void ConnectionChanged(BluetoothLEDevice sender,object args)
            => Post(()=>{
                if(ready && phone?.ConnectionStatus==BluetoothConnectionStatus.Disconnected)
                    Lost("手机蓝牙已断开，请重新配对。");
            });

        // Indications are acknowledged by the OS before the WebView has
        // processed them. Bound both the thread hop and the renderer queue.
        void Data(GattCharacteristic sender,GattValueChangedEventArgs args)
        {
            if(disposed)return;
            int count=Interlocked.Increment(ref pending);
            if(count>128)
            {
                if(count==129)Post(()=>Lost("接收蓝牙数据过多，请稍后重新连接。"));
                return;
            }
            byte[] bytes;
            try
            {
                var buffer=args.CharacteristicValue;
                if(buffer.Length is 0 or >512){Post(()=>Lost("收到无效蓝牙分片。"));return;}
                bytes=new byte[buffer.Length];
                using var reader=DataReader.FromBuffer(buffer);
                reader.ReadBytes(bytes);
            }
            catch(Exception e) when(e is COMException or InvalidOperationException or ArgumentException)
            {
                Post(()=>Lost("蓝牙数据读取失败，请重新配对。"));
                return;
            }
            Post(()=>{
                if(!ready){Lost("手机过早发送了蓝牙数据。");return;}
                send(new { @event="ble",data=new { token=Token,type="frame",ticket=++ticket,
                    value=Convert.ToBase64String(bytes) } });
            });
        }

        public void Accept(int n)
        {
            if(!ready || n!=accepted+1 || n>ticket)throw new BleError("蓝牙接收顺序异常。");
            accepted=n;
            Interlocked.Decrement(ref pending);
        }

        public async Task Write(string? value)
        {
            if(!ready || writing || rx==null || string.IsNullOrEmpty(value) || value.Length>684)
                throw new BleError("蓝牙通道尚未就绪或分片无效。");
            byte[] bytes=Convert.FromBase64String(value);
            if(bytes.Length is 0 or >512)throw new BleError("蓝牙分片长度无效。");
            writing=true;
            var ct=cancellation.Token;
            using var writer=new DataWriter();
            writer.WriteBytes(bytes);
            var status=await rx.WriteValueAsync(writer.DetachBuffer(),GattWriteOption.WriteWithResponse).AsTask(ct);
            ct.ThrowIfCancellationRequested();
            Success(status,"手机未确认蓝牙写入，请重新连接。");
            writing=false;
        }

        public void Dispose()
        {
            if(disposed)return;
            disposed=true;
            deadline.Dispose();
            cancellation.Cancel();
            cancellation.Dispose();
            // Even if a driver was unplugged, release all the other handles.
            static void Release(Action fn)
            {
                try {fn();}catch(Exception e) when(e is COMException or InvalidOperationException) {}
            }
            Release(StopScan);
            if(tx!=null)Release(()=>tx.ValueChanged-=Data);
            if(phone!=null)Release(()=>phone.ConnectionStatusChanged-=ConnectionChanged);
            if(service!=null)Release(service.Dispose);
            if(phone!=null)Release(phone.Dispose);
        }
    }
}
