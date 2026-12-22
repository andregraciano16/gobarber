import User from '../infra/typeorm/entities/User';

type IUpdateUserDTO = Partial<Pick<User, 'name' | 'email' | 'password' | 'avatar'>>;

export default IUpdateUserDTO;
