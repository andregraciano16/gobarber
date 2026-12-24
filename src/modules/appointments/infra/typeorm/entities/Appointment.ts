import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    ManyToOne,
    JoinColumn,
    Index,
} from 'typeorm';
import User from '../../../../users/infra/typeorm/entities/User';

export const UNIQUE_PROVIDER_DATE = 'UniqueAppointmentProviderDate';
export const UNIQUE_USER_DATE = 'UniqueAppointmentUserDate';

@Entity('appointments')
// Um cancelado não ocupa o horário.
@Index(UNIQUE_PROVIDER_DATE, ['providerId', 'date'], { unique: true, where: '"canceled_at" IS NULL' })
@Index(UNIQUE_USER_DATE, ['userId', 'date'], { unique: true, where: '"canceled_at" IS NULL' })
// A agenda também busca os cancelados, que ficam fora dos índices únicos.
@Index('AppointmentProviderDate', ['providerId', 'date'])
class Appointment {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    // Nulo quando o prestador foi excluído.
    @Column({ name: 'provider_id', type: 'uuid', nullable: true })
    providerId: string | null;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'provider_id' })
    provider: User;

    // Nulo quando o cliente foi excluído.
    @Column({ name: 'user_id', type: 'uuid', nullable: true })
    userId: string | null;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'user_id' })
    user: User;

    @Column('timestamp with time zone')
    date: Date;

    // Nulo enquanto o agendamento está ativo.
    @Column({ name: 'canceled_at', type: 'timestamp with time zone', nullable: true })
    canceledAt: Date | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updateAt: Date;
}

export default Appointment;
